import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { toolRisks } from '@sanaa/contracts';
import { compose, migrations } from '../src/composition/index.js';
import { slices } from '../src/composition/manifest.js';
import builtInToolRisks from './fixtures/built-in-tool-risks.json' with { type: 'json' };

test('the migration IDs are unique and retain their application order', () => {
  const ids = migrations.map(migration => migration.id);
  assert.deepEqual(ids, [
    '0001_library_assets', '0002_library_folders', '0003_canvas_documents', '0004_video_jobs',
    '0005_studio_activity', '0006_studio_chat', '0007_fonts', '0008_brand', '0009_canvas_history',
    '0009_studio_conversations', '0010_project', '0010_studio_modules', '0011_studio_settings',
    '0012_project_history', '0013_studio_chat_settings',
  ]);
  assert.equal(new Set(ids).size, ids.length);
});

test('boot mounts each manifest slice and attaches tools with the reviewed risks', async t => {
  const mounts = Object.entries(slices).map(([id, slice]) => [id, t.mock.method(slice, 'mount')] as const);
  const root = await mkdtemp(join(tmpdir(), 'sanaa-composition-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, modules: [] });
  try {
    for (const [id, mount] of mounts) {
      assert.equal(mount.mock.callCount(), 1, id);
      const slice = await mount.mock.calls[0]?.result;
      assert.ok(slice?.tools.length, id);
      for (const tool of slice.tools) assert.equal(host.registry.get(tool.id), tool, tool.id);
    }
    assert.deepEqual(toolRisks([...host.registry.values()]), builtInToolRisks);
  } finally {
    await host.close();
  }
});
