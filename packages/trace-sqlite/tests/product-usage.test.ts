import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { localTracePath, openLocalTrace } from '../src/index.js';

test('Product usage counts survive reopening with recording off until cleared', async context => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-usage-'));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const path = localTracePath(dir);
  const trace = openLocalTrace({ path });
  assert.ok(trace);
  try {
    assert.ok(trace.productAnalytics);
    for (let i = 0; i < 2; i++) await trace.productAnalytics.capture({ name: 'app_started', userId: 'anonymous' });
    const report = await trace.reader.readProductUsage?.({});
    assert.equal(report?.recording, true);
    assert.deepEqual(report?.rows.map(({ name, count }) => [name, count]), [['app_started', 2]]);
  } finally { await trace.close(); }

  await checkPaused(path);
});

async function checkPaused(path: string) {
  const paused = openLocalTrace({ path }, { localProductAnalytics: false });
  assert.ok(paused);
  try {
    assert.equal(paused.productAnalytics, undefined);
    const report = await paused.reader.readProductUsage?.({});
    assert.equal(report?.recording, false);
    assert.equal(report?.rows[0]?.count, 2);
    await paused.clear({});
    assert.deepEqual((await paused.reader.readProductUsage?.({}))?.rows, []);
  } finally { await paused.close(); }
}
