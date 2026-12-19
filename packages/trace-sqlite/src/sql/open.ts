import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

type Statement = { sql: string; params?: readonly SQLInputValue[] };

/** The plugin's `open` port over Node's built-in SQLite driver. */
export function openTraceDatabase(required: { path: string }) {
  // The server and the chat worker write the same file: WAL plus a busy timeout lets both wait instead of failing.
  // A fresh run names a trace folder that does not exist yet; without it every trace write fails quietly.
  mkdirSync(dirname(required.path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(required.path, { timeout: 5000 });
  try {
    db.exec('PRAGMA journal_mode = WAL');
  } catch (error) {
    try { db.close(); }
    catch { /* Preserve the WAL setup error if the driver also fails to close. */ }
    throw error;
  }
  return {
    exec: ({ sql }: { sql: string }) => { db.exec(sql); },
    run: ({ sql, params = [] }: Statement) => Number(db.prepare(sql).run(...params).changes),
    query: ({ sql, params = [] }: Statement) => db.prepare(sql).all(...params),
    transaction: async <T>({ work }: { work: () => T | Promise<T> }) => runTransaction({ db, work }),
    close: () => { if (db.isOpen) db.close(); },
  };
}

async function runTransaction<T>(required: { db: DatabaseSync; work: () => T | Promise<T> }): Promise<T> {
  const { db, work } = required;
  // IMMEDIATE takes the write lock up front, so a second process waits on the busy timeout instead of failing.
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = await work();
    db.exec('COMMIT');
    return value;
  } catch (error) {
    rollback({ db, error });
    throw error;
  }
}

function rollback(required: { db: DatabaseSync; error: unknown }): void {
  const { db, error } = required;
  if (!db.isTransaction) return;
  try { db.exec('ROLLBACK'); }
  catch (rollbackError) { throw new AggregateError([error, rollbackError], 'Could not roll back the trace transaction'); }
}
