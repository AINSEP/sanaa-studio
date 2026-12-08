import { project, projectSummary, type SqlPort } from '@sanaa/contracts';
import { z } from 'zod';
import type { ProjectRepo } from '../../ports.js';

const row = z.object({ payload: z.string() });
export function createProjectRepo(sql: SqlPort): ProjectRepo {
  return {
    async get(id) {
      const { rows } = await sql.query({ text: 'SELECT payload FROM projects WHERE id = ?', args: [id] });
      return rows[0] ? project.parse(JSON.parse(row.parse(rows[0]).payload)) : undefined;
    },
    async list({ after = '', limit }) {
      const { rows } = await sql.query({ text: 'SELECT id, revision, name FROM projects WHERE id > ? ORDER BY id LIMIT ?', args: [after, limit] });
      return rows.map(value => projectSummary.parse(value));
    },
    async insert(value) {
      const result = await sql.query({ text: 'INSERT INTO projects (id, revision, name, payload) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
        args: [value.id, value.revision, value.document.name, JSON.stringify(project.parse(value))] });
      return result.affected === 1;
    },
    async replace(value, previous) {
      const result = await sql.query({ text: 'UPDATE projects SET revision = ?, name = ?, payload = ? WHERE id = ? AND revision = ?',
        args: [value.revision, value.document.name, JSON.stringify(project.parse(value)), value.id, previous] });
      return result.affected === 1;
    },
  };
}
