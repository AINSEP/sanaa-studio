import { job, type Job, type Records, type SqlPort } from '@sanaa/contracts';
import { z } from 'zod';
const row = z.object({ payload: z.string() });
const decode = (value: unknown) => job.parse(JSON.parse(row.parse(value).payload));

export function createVideoRepo(sql: SqlPort): Records<Job> {
  return {
    async get(id) {
      const { rows } = await sql.query({ text: 'SELECT payload FROM video_jobs WHERE id = ?', args: [id] });
      return rows[0] === undefined ? undefined : decode(rows[0]);
    },
    async list({ after = '', limit = 100 } = {}) {
      const { rows } = await sql.query({ text: 'SELECT payload FROM video_jobs WHERE id > ? ORDER BY id LIMIT ?', args: [after, limit] });
      return rows.map(decode);
    },
    async insert(value) {
      return (await sql.query({ text: 'INSERT INTO video_jobs (id, payload) VALUES (?, ?) ON CONFLICT (id) DO NOTHING',
        args: [value.id, JSON.stringify(job.parse(value))] })).affected === 1;
    },
    async replace(value) {
      return (await sql.query({ text: 'UPDATE video_jobs SET payload = ? WHERE id = ?',
        args: [JSON.stringify(job.parse(value)), value.id] })).affected === 1;
    },
  };
}
