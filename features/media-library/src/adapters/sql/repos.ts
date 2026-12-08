import { asset, folder, type Probe, type SqlPort } from '@sanaa/contracts';
import { z } from 'zod';
import type { Records } from '@sanaa/contracts';

const row = z.object({ payload: z.string() });

function table<T extends { id: string }>(required: { sql: SqlPort; name: 'library_assets' | 'library_folders'; schema: z.ZodType<T> }): Records<T> {
  const { sql, name, schema } = required;
  const decode = (value: unknown) => schema.parse(JSON.parse(row.parse(value).payload));
  return {
    async get(id) {
      const { rows } = await sql.query({ text: `SELECT payload FROM ${name} WHERE id = ?`, args: [id] });
      return rows[0] === undefined ? undefined : decode(rows[0]);
    },
    async list({ after = '', limit = 100 } = {}) {
      const { rows } = await sql.query({ text: `SELECT payload FROM ${name} WHERE id > ? ORDER BY id LIMIT ?`, args: [after, limit] });
      return rows.map(decode);
    },
    async insert(value) {
      return (await sql.query({ text: `INSERT INTO ${name} (id, payload) VALUES (?, ?) ON CONFLICT (id) DO NOTHING`, args: [value.id, JSON.stringify(schema.parse(value))] })).affected === 1;
    },
    async replace(value) {
      return (await sql.query({ text: `UPDATE ${name} SET payload = ? WHERE id = ?`, args: [JSON.stringify(schema.parse(value)), value.id] })).affected === 1;
    },
  };
}
export function createLibraryRepos(sql: SqlPort) {
  return {
    assets: table({ sql, name: 'library_assets', schema: asset }),
    folders: table({ sql, name: 'library_folders', schema: folder }),
    async patchProbe(id: string, probe: Probe) {
      await sql.query({ text: "UPDATE library_assets SET payload = json_set(payload, '$.probe', json(?)) WHERE id = ?",
        args: [JSON.stringify(probe), id] });
    },
  };
}
