import { setInterval } from 'node:timers';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { createCanvasRepo } from '../../src/adapters/sql/repo.js';
import type { SqlPort } from '@sanaa/contracts';

const [path, id] = process.argv.slice(2);
if (!path || !id) throw new Error('Missing crash fixture arguments.');
const db = new DatabaseSync(path);
db.exec('PRAGMA cache_size = 4; PRAGMA cache_spill = ON; PRAGMA synchronous = FULL; BEGIN IMMEDIATE;');
const port: SqlPort = {
  async query({ text, args = [] }) {
    const stmt = db.prepare(text);
    const input = args as SQLInputValue[];
    return stmt.columns().length ? { rows: stmt.all(...input), affected: 0 } : { rows: [], affected: Number(stmt.run(...input).changes) };
  },
};
const repo = createCanvasRepo(port);
const before = await repo.get(id);
if (!before) throw new Error('Missing committed artboard.');
const after = structuredClone(before);
after.revision++;
after.name = 'Interrupted';
const board = after.pages[0]?.artboards[0];
if (!board) throw new Error('Missing crash fixture artboard.');
// Make the update larger than SQLite's page cache so pages can spill before COMMIT.
for (const layer of board.layers) if (layer.content.kind === 'text') layer.content.text = 'x'.repeat(1000);
const written = await repo.commit({ next: after, expected: before.revision, history: {
  past: [{ command: 'batch', revision: after.revision, before, after }], future: [],
} });
if (!written || !process.send) throw new Error('The interrupted transaction did not begin.');
process.send('uncommitted-write');
setInterval(() => undefined, 60_000);
