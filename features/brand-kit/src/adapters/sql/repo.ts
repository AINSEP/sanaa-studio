import { brand, id, type SqlPort, type Brand } from '@sanaa/contracts';
import { z } from 'zod';
import type { BrandRepo } from '../../ports.js';

const payload = z.object({ payload: z.string() });
const decode = (value: unknown) => brand.parse(JSON.parse(payload.parse(value).payload));
const encode = (value: Brand) => JSON.stringify(brand.parse(value));

export function createBrandRepo(sql: SqlPort): BrandRepo {
  return {
    async get(id) {
      const { rows } = await sql.query({ text: 'SELECT payload FROM brand_kits WHERE id = ?', args: [id] });
      return rows[0] ? decode(rows[0]) : undefined;
    },
    async list({ after = '', limit }) {
      const { rows } = await sql.query({ text: 'SELECT payload FROM brand_kits WHERE id > ? ORDER BY id LIMIT ?', args: [after, limit] });
      return rows.map(decode);
    },
    async insert(value) {
      return (await sql.query({ text: 'INSERT INTO brand_kits (id, revision, payload) VALUES (?, ?, ?) ON CONFLICT (id) DO NOTHING',
        args: [value.id, value.revision, encode(value)] })).affected === 1;
    },
    async replace(value, { revision }) {
      return (await sql.query({ text: 'UPDATE brand_kits SET payload = ?, revision = ? WHERE id = ? AND revision = ?',
        args: [encode(value), value.revision, value.id, revision] })).affected === 1;
    },
    async remove({ id, revision }) {
      return (await sql.query({ text: 'DELETE FROM brand_kits WHERE id = ? AND revision = ?', args: [id, revision] })).affected === 1;
    },
    async activeId() {
      const { rows } = await sql.query({ text: 'SELECT id FROM brand_selection JOIN brand_kits ON brand_kits.id = brand_selection.brand_id WHERE slot = 1' });
      return rows[0] ? z.object({ id }).parse(rows[0]).id : null;
    },
    async setActive(id) {
      await sql.query({ text: 'INSERT INTO brand_selection (slot, brand_id) VALUES (1, ?) ON CONFLICT (slot) DO UPDATE SET brand_id = excluded.brand_id', args: [id] });
    },
  };
}
