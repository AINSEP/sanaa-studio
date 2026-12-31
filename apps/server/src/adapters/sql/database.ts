import { acquireSqliteLock, openNodeSqlite } from '@jini-ai/db/sqlite';
import { sqliteKernel } from '@jini-ai/db/kernel/sqlite';
import { migrate, sourceChecksum } from '@jini-ai/db/migrate';
import { CompiledQuery } from 'kysely';
import { observeNativeSqlite } from '@jini-ai/core/contracts/storage';
import { createChatMaintenanceForKernel, startChatExpirySweep } from '@jini-ai/chat/store/runtime';
import type { ChatDatabase } from '@jini-ai/chat/store/sqlite';
import type { Migration, TransactionalSql } from '@sanaa/contracts';
import type { ObservabilityPort } from '@jini-ai/core/contracts/observability';

/** Held until released, or until the process dies: the OS lets go of it. */
export function lockDataRoot(path: string) { return acquireSqliteLock(path); }

export async function openDatabase(required: { path: string; migrations: readonly Migration[]; observability?: ObservabilityPort }) {
  const native = openNodeSqlite(required.path);
  let tables: string[];
  try {
    // Autosave reports success only after SQLite has synced the commit.
    native.exec('PRAGMA synchronous = FULL');
    await migrate({
      kernel: sqliteKernel({ source: native }), ledgerTable: 'sanaa_migrations',
      steps: required.migrations.map(step => {
        if (sourceChecksum({ text: step.sql }) !== step.checksum) throw new Error('Migration source does not match its pinned checksum.');
        // All statements execute on the same single connection inside the migration transaction.
        // A prepared statement would run only the first DDL statement in a multi-table step.
        return { id: step.id, checksum: step.checksum, up: async () => { native.exec(step.sql); } };
      }),
    }, { historyCheck: 'ordered-prefix', appName: 'Sanaa Studio' });
    tables = native.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(row => String((row as { name: unknown }).name));
  } catch (error) {
    native.close();
    throw error;
  }
  // Wrapped after the migrations, so every query from here on (the port's and the chat store's) is timed once, under its
  // operation and table. Neither the SQL nor its values reach the trace.
  const source = observeNativeSqlite({ db: native, tables }, { observability: required.observability });
  const kernel = sqliteKernel<ChatDatabase>({ source });
  const port: TransactionalSql = {
    transaction: work => kernel.transaction(work),
    async query(input) {
      const result = await kernel.run(db => db.executeQuery(CompiledQuery.raw(input.text, [...input.args ?? []])));
      return { rows: result.rows, affected: Number(result.numAffectedRows ?? 0) };
    },
  };
  return { port, kernel, close: () => native.close() };
}

export function startHistoryMaintenance({ kernel, historyCompaction }: {
  kernel: Awaited<ReturnType<typeof openDatabase>>['kernel']; historyCompaction: boolean;
}, { onError }: { onError(error: unknown): void }) {
  const maintenance = createChatMaintenanceForKernel({ kernel }, { historyCompaction });
  return startChatExpirySweep({ maintenance }, { onError });
}
