import { projectVersion, Refusal, requireFound, versionSummary, type TransactionalSql, type VersionTarget } from '@sanaa/contracts';
import { z } from 'zod';
import type { VersionStore } from '../../versions/index.js';

const row = z.object({ summary: z.string() });
const detail = row.extend({ document: z.string(), format: z.literal(1) });
const missing = 'This project restore point does not exist.';

export function createVersionStore(sql: TransactionalSql): VersionStore {
  return {
    transaction: work => sql.transaction(work),
    async list(id) {
      const { rows } = await sql.query({ text: 'SELECT summary FROM project_versions WHERE project_id = ? ORDER BY rowid DESC', args: [id] });
      return rows.map(item => versionSummary.parse(JSON.parse(row.parse(item).summary)));
    },
    async get({ id, versionId }: VersionTarget) {
      const { rows } = await sql.query({ text: 'SELECT summary, format, document FROM project_versions WHERE project_id = ? AND version_id = ?',
        args: [id, versionId] });
      const saved = requireFound(rows[0], missing);
      try {
        const { summary, document } = detail.parse(saved);
        return projectVersion.parse({ ...JSON.parse(summary), document: JSON.parse(document) });
      } catch {
        throw new Refusal('invalid_input', 'This restore point is damaged or has an unsupported format.');
      }
    },
    async insert(summary, document) {
      await sql.query({ text: 'INSERT INTO project_versions (project_id, version_id, summary, format, document) VALUES (?, ?, ?, 1, ?)',
        args: [summary.id, summary.versionId, JSON.stringify(summary), document] });
    },
    async remove({ id, versionId }) {
      const { affected } = await sql.query({ text: 'DELETE FROM project_versions WHERE project_id = ? AND version_id = ?', args: [id, versionId] });
      if (!affected) throw new Refusal('not_found', missing);
      return { id, versionId };
    },
  };
}
