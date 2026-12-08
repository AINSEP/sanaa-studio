import { document, type SqlPort } from '@sanaa/contracts';
import { emptyHistory, storedHistory } from '../../history.js';
import type { CanvasRepo } from '../../ports.js';
import { z } from 'zod';

const row = z.object({ payload: z.string() });
const journal = row.extend({ previous: z.string().nullable(), history: z.string().nullable() });
const decode = (value: unknown) => document.parse(JSON.parse(row.parse(value).payload));

function readJournal(value: unknown) {
  if (!value) return structuredClone(emptyHistory);
  const { payload, history, previous } = journal.parse(value);
  if (history !== null) return storedHistory.parse(JSON.parse(history));
  // Upgrade the last pre-history undo slot without rewriting documents on open.
  if (previous === null) return structuredClone(emptyHistory);
  const after = decode({ payload });
  const before = decode({ payload: previous });
  return storedHistory.parse({ past: [{ command: 'legacy', revision: after.revision, before, after }], future: [] });
}

export function createCanvasRepo(sql: SqlPort): CanvasRepo {
  return {
    async get(id) {
      const { rows } = await sql.query({ text: 'SELECT payload FROM canvas_documents WHERE id = ?', args: [id] });
      return rows[0] === undefined ? undefined : decode(rows[0]);
    },
    async list({ after = '', limit = 100 } = {}) {
      const { rows } = await sql.query({ text: 'SELECT payload FROM canvas_documents WHERE id > ? ORDER BY id LIMIT ?', args: [after, limit] });
      return rows.map(decode);
    },
    async insert(value) {
      return (await sql.query({ text: 'INSERT INTO canvas_documents (id, slug, payload, revision) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
        args: [value.id, value.slug, JSON.stringify(document.parse(value)), value.revision] })).affected === 1;
    },
    async history(id) {
      const { rows } = await sql.query({ text: 'SELECT payload, previous, history FROM canvas_documents WHERE id = ?', args: [id] });
      return readJournal(rows[0]);
    },
    async commit({ next, expected, history }) {
      // A single SQLite statement atomically publishes both the document and the undo/redo cursor.
      return (await sql.query({ text: 'UPDATE canvas_documents SET payload = ?, revision = ?, history = ?, previous = NULL WHERE id = ? AND revision = ?',
        args: [JSON.stringify(document.parse(next)), next.revision, JSON.stringify(history), next.id, expected] })).affected === 1;
    },
    async replace(value) {
      return (await sql.query({ text: 'UPDATE canvas_documents SET slug = ?, payload = ?, revision = ?, history = NULL, previous = NULL WHERE id = ?',
        args: [value.slug, JSON.stringify(document.parse(value)), value.revision, value.id] })).affected === 1;
    },
  };
}
