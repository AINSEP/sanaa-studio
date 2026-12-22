import { backup, DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { SqliteDb, SqliteSyncStatement, SqliteSyncTransaction } from '@jini-ai/core/contracts/storage';
import { withSyncSqliteTransaction } from '@jini-ai/db/kernel/sqlite';

function bind(values: unknown[]) {
  // Jini's Kysely wrapper passes one array, while its sync catalog passes spread values.
  return (values.length === 1 && Array.isArray(values[0]) ? values[0] : values) as SQLInputValue[];
}

export function openNodeSqlite(name: string): SqliteDb {
  const db = new DatabaseSync(name);
  let open = true;
  const exec = (source: string) => db.exec(source);
  return {
    name, memory: name === ':memory:', exec,
    get open() { return open; },
    get inTransaction() { return db.isTransaction; },
    prepare: ((source: string) => {
      const statement = db.prepare(source);
      return {
        reader: statement.columns().length > 0,
        all: (...values: unknown[]) => statement.all(...bind(values)),
        get: (...values: unknown[]) => statement.get(...bind(values)),
        run: (...values: unknown[]) => statement.run(...bind(values)),
        iterate: (...values: unknown[]) => statement.iterate(...bind(values)),
      } satisfies SqliteSyncStatement;
    }) as SqliteDb['prepare'],
    pragma(source, options) {
      const rows = db.prepare('PRAGMA ' + source).all();
      return options?.simple ? Object.values(rows[0] ?? {})[0] : rows;
    },
    transaction<Args extends unknown[], Result>(body: (...args: Args) => Result): SqliteSyncTransaction<Args, Result> {
      const scoped = (mode: string) => (...args: Args): Result => {
        // Nested work gets a savepoint, so its failure never ends the transaction around it.
        if (db.isTransaction) return withSyncSqliteTransaction({ db, work: () => body(...args) }, { mode: 'savepoint' });
        exec('BEGIN ' + mode);
        try {
          const result = body(...args);
          exec('COMMIT');
          return result;
        } catch (error) {
          if (db.isTransaction) exec('ROLLBACK');
          throw error;
        }
      };
      return Object.assign(scoped('DEFERRED'), { deferred: scoped('DEFERRED'), immediate: scoped('IMMEDIATE'), exclusive: scoped('EXCLUSIVE') });
    },
    backup: destination => backup(db, destination),
    close() { db.close(); open = false; },
  };
}

export function acquireSqliteLock(path: string) {
  const db = new DatabaseSync(path);
  try {
    db.exec('BEGIN EXCLUSIVE');
    return () => db.close();
  } catch (error) {
    db.close();
    throw error;
  }
}
