import { acquireSqliteLock, openNodeSqlite } from '@jini-ai/db/sqlite';
import { sqliteKernel } from '@jini-ai/db/kernel/sqlite';
import { migrate, sourceChecksum } from '@jini-ai/db/migrate';
import { CompiledQuery } from 'kysely';
import type { ChatDatabase } from '@jini-ai/chat/store/sqlite';
import type { Migration, SqlPort } from '@sanaa/contracts';
import type { ObservabilityPort } from '@jini-ai/core/contracts/observability';

/** Held until released, or until the process dies: the OS lets go of it. */
export function lockDataRoot(path: string) { return acquireSqliteLock(path); }

export async function openDatabase(required: { path: string; migrations: readonly Migration[]; observability?: ObservabilityPort }) {
  const native = openNodeSqlite(required.path);
  const kernel = sqliteKernel<ChatDatabase>({ source: native });
  try {
    // Autosave reports success only after SQLite has synced the commit.
    native.exec('PRAGMA synchronous = FULL');
    await migrate({
      kernel, ledgerTable: 'sanaa_migrations',
      steps: required.migrations.map(step => {
        if (sourceChecksum({ text: step.sql }) !== step.checksum) throw new Error('Migration source does not match its pinned checksum.');
        // All statements execute on the same single connection inside the migration transaction.
        // A prepared statement would run only the first DDL statement in a multi-table step.
        return { id: step.id, checksum: step.checksum, up: async () => { native.exec(step.sql); } };
      }),
    }, { historyCheck: 'ordered-prefix', appName: 'Sanaa Studio' });
  } catch (error) {
    native.close();
    throw error;
  }
  const port: SqlPort = {
    async query(input) {
      const tracker = required.observability?.trackDbQuery({ system: 'sqlite' });
      try {
        const result = await kernel.run(db => db.executeQuery(CompiledQuery.raw(input.text, [...input.args ?? []])));
        return { rows: result.rows, affected: Number(result.numAffectedRows ?? 0) };
      } finally {
        tracker?.end({ operation: 'statement' });
      }
    },
  };
  return { port, kernel, close: () => native.close() };
}
