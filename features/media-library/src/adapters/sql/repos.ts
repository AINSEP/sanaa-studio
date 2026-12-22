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
    freeName: (name: string, taken: ReadonlySet<string> = new Set()) => freeName({ sql, name, taken }),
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

/** `name`, else `name-2`, `name-3`... before the extension: the first that no Library item and nothing in `taken` uses. */
async function freeName({ sql, name, taken }: { sql: SqlPort; name: string; taken: ReadonlySet<string> }) {
  // Craft project extensions (.tcraft, .mcraft, .deckcraft) are longer than ordinary ones.
  const extension = /\.(?:[a-z0-9]{1,5}|[a-z]+craft)$/i.exec(name)?.[0] ?? '';
  const base = name.slice(0, name.length - extension.length);
  for (let count = 1; ; count += 1) {
    const tail = '-' + count + extension;
    const candidate = count === 1 ? name : base.slice(0, 160 - tail.length) + tail;
    if (taken.has(candidate)) continue;
    const { rows } = await sql.query({ text: "SELECT 1 FROM library_assets WHERE json_extract(payload, '$.name') = ? LIMIT 1", args: [candidate] });
    if (!rows.length) return candidate;
  }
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
