import { z } from 'zod';
import type { Migration, SqlPort } from '@sanaa/contracts';

const ddl = 'CREATE TABLE studio_modules (id TEXT PRIMARY KEY NOT NULL, installed INTEGER NOT NULL)';
export const modulesMigration: Migration = { id: '0010_studio_modules', sql: ddl, checksum: 'bdf7f49ee556c450e2ad843dd594e1dc8f4a5ae6dd624ef853274dea072c4b61' };
const rows = z.array(z.object({ id: z.string() }));

/** Installed module IDs, so an owner's choice survives a restart. Only IDs are stored: module code always comes from composition. */
export function createModuleStore(required: { sql: SqlPort; now: () => number }) {
  return {
    async list() {
      const result = await required.sql.query({ text: 'SELECT id FROM studio_modules ORDER BY installed, id', args: [] });
      return rows.parse(result.rows).map(row => row.id);
    },
    async add(id: string) {
      await required.sql.query({ text: 'INSERT OR REPLACE INTO studio_modules (id, installed) VALUES (?, ?)', args: [id, required.now()] });
    },
    async remove(id: string) {
      await required.sql.query({ text: 'DELETE FROM studio_modules WHERE id = ?', args: [id] });
    },
  };
}
export type ModuleStore = ReturnType<typeof createModuleStore>;

