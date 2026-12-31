import { project, projectSummary, Refusal, type SqlPort } from '@sanaa/contracts';
import { z } from 'zod';
import { damagedHistory, emptyHistory, projectChanged, projectHistory } from '../../history.js';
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
    async remove(id, expected) {
      return (await sql.query({ text: 'DELETE FROM projects WHERE id = ? AND revision = ?', args: [id, expected] })).affected === 1;
    },
    async history(id, expected) {
      const { rows } = await sql.query({ text: 'SELECT revision, history FROM projects WHERE id = ?', args: [id] });
      if (!rows[0]) throw new Refusal('not_found', 'The project does not exist.');
      const { revision, history } = z.object({ revision: z.number().int(), history: z.string().nullable() }).parse(rows[0]);
      if (expected !== undefined && revision !== expected) throw projectChanged();
      if (history === null) return emptyHistory();
      try {
        return projectHistory.parse(JSON.parse(history));
      } catch {
        throw damagedHistory();
      }
    },
    async commit({ next, expected, history }) {
      const result = await sql.query({ text: 'UPDATE projects SET revision = ?, name = ?, payload = ?, history = ? WHERE id = ? AND revision = ?',
        args: [next.revision, next.document.name, JSON.stringify(project.parse(next)), JSON.stringify(history), next.id, expected] });
      return result.affected === 1;
    },
  };
}
export { createVersionStore } from './versions.js';
