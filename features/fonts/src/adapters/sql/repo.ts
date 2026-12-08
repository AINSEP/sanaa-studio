import { fontRecord, type SqlPort } from '@sanaa/contracts';
import { z } from 'zod';
import type { FontRepo } from '../../ports.js';

const payload = z.object({ payload: z.string() });
const decode = (value: unknown) => fontRecord.parse(JSON.parse(payload.parse(value).payload));
const first = (rows: unknown[]) => rows[0] ? decode(rows[0]) : undefined;

export function createFontRepo(sql: SqlPort): FontRepo {
  return {
    async get(id) {
      return first((await sql.query({ text: 'SELECT payload FROM font_library WHERE id = ?', args: [id] })).rows);
    },
    async byCatalog(key) {
      return first((await sql.query({ text: 'SELECT payload FROM font_library WHERE catalog_key = ?', args: [key] })).rows);
    },
    async list({ after = '', limit }) {
      const { rows } = await sql.query({ text: 'SELECT payload FROM font_library WHERE id > ? ORDER BY id LIMIT ?', args: [after, limit] });
      return rows.map(decode);
    },
    async insert(value) {
      return (await sql.query({ text: 'INSERT INTO font_library (id, catalog_key, payload) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        args: [value.id, value.source.kind === 'catalog' ? value.source.key : null, JSON.stringify(fontRecord.parse(value))] })).affected === 1;
    },
    async remove(id) { await sql.query({ text: 'DELETE FROM font_library WHERE id = ?', args: [id] }); },
  };
}
