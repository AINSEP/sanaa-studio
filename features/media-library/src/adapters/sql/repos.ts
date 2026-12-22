import { asset, folder, Refusal, type Asset, type Probe, type SqlPort } from '@sanaa/contracts';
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
    assets: { ...table({ sql, name: 'library_assets', schema: asset }), list: newestAssets(sql) },
    folders: table({ sql, name: 'library_folders', schema: folder }),
    insertDerived: (values: readonly Asset[]) => insertDerived(sql, values),
    async patchProbe(id: string, probe: Probe) {
      await sql.query({ text: "UPDATE library_assets SET payload = json_set(payload, '$.probe', json(?)) WHERE id = ?",
        args: [JSON.stringify(probe), id] });
    },
  };
}

/** Newest first; IDs are random, so they only break ties. The cursor stays the last ID of the previous page. */
function newestAssets(sql: SqlPort): Records<Asset>['list'] {
  const created = "json_extract(payload, '$.createdAt')";
  return async ({ after = '', limit = 100 } = {}) => {
    const { rows } = await sql.query({
      text: `SELECT payload FROM library_assets
        WHERE ? = '' OR (${created}, id) < (SELECT ${created}, id FROM library_assets WHERE id = ?)
        ORDER BY ${created} DESC, id DESC LIMIT ?`,
      args: [after, after, limit],
    });
    return rows.map(value => asset.parse(JSON.parse(row.parse(value).payload)));
  };
}

/** Publish all outputs atomically. On retry, only an ID with the same provenance may already exist. */
async function insertDerived(sql: SqlPort, values: readonly Asset[]) {
  const ids = values.map(value => value.id);
  if (new Set(ids).size !== ids.length) throw new Refusal('conflict', 'A job output ID was used more than once.');
  const payload = JSON.stringify(values.map(value => asset.parse(value)));
  const { rows } = await sql.query({
    text: `WITH outputs AS (
      SELECT json_extract(value, '$.id') AS id, value AS payload FROM json_each(?)
    )
    INSERT INTO library_assets (id, payload)
    SELECT id, payload FROM outputs
    WHERE NOT EXISTS (
      SELECT 1 FROM outputs next JOIN library_assets prior ON next.id = prior.id
      WHERE json_extract(next.payload, '$.provenance') IS NOT json_extract(prior.payload, '$.provenance')
    )
    ON CONFLICT (id) DO UPDATE SET payload = library_assets.payload RETURNING id`,
    args: [payload],
  });
  if (rows.length !== ids.length) throw new Refusal('conflict', 'This request ID was already used for a different item.');
  return ids;
}
