import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Migration, SqlPort } from '@sanaa/contracts';

const ddl = 'CREATE TABLE studio_activity (id TEXT PRIMARY KEY NOT NULL, occurred INTEGER NOT NULL, tool TEXT NOT NULL, caller TEXT NOT NULL, state TEXT NOT NULL)';
export const activityMigration: Migration = { id: '0005_studio_activity', sql: ddl, checksum: '29c4345010916be465cb2e2abdce53e5c4f4543835e7e230dfa68d68bb8bebeb' };
const row = z.object({ id: z.uuid(), occurred: z.number(), tool: z.string(), caller: z.enum(['owner', 'agent']), state: z.string() });
export function createActivity(required: { sql: SqlPort; now: () => number }) {
  return {
    async append(input: { tool: string; caller: 'owner' | 'agent'; state: string }) {
      await required.sql.query({ text: 'INSERT INTO studio_activity (id, occurred, tool, caller, state) VALUES (?, ?, ?, ?, ?)',
        args: [randomUUID(), required.now(), input.tool, input.caller, input.state] });
    },
    async list(limit: number) {
      const result = await required.sql.query({ text: 'SELECT id, occurred, tool, caller, state FROM studio_activity ORDER BY occurred DESC, id DESC LIMIT ?', args: [limit] });
      return z.array(row).parse(result.rows);
    },
  };
}

// Kept separate from migration startup checks so the pinned value cannot silently track changed DDL.
export function activityChecksum() { return createHash('sha256').update(ddl).digest('hex'); }
