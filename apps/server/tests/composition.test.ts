import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { toolRisks, type ModuleServices } from '@sanaa/contracts';
import { compose, migrations } from '../src/composition/index.js';
import { productionModules } from '../src/composition/modules.js';
import { slices } from '../src/composition/manifest.js';
import moduleToolRisks from './fixtures/module-tool-risks.json' with { type: 'json' };
import builtInToolRisks from './fixtures/built-in-tool-risks.json' with { type: 'json' };

test('the migration IDs are unique and retain their application order', () => {
  const ids = migrations.map(migration => migration.id);
  assert.deepEqual(ids, [
    '0001_library_assets', '0002_library_folders', '0003_canvas_documents', '0004_video_jobs',
    '0005_studio_activity', '0006_studio_chat', '0007_fonts', '0008_brand', '0009_canvas_history',
    '0009_studio_conversations', '0010_project', '0010_studio_modules', '0011_studio_settings',
    '0012_project_history', '0013_studio_chat_settings', '0014_project_versions',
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

async function moduleDeclarations(root: string, t: TestContext) {
  const engine = join(root, 'presence-only');
  await writeFile(engine, '', { mode: 0o700 });
  const unexpected = () => { throw new Error('Reading declarations must not call a module service.'); };
  const services: ModuleServices = {
    library: { read: unexpected, publishMany: unexpected }, staging: unexpected, report: unexpected,
  };
  const editors = { connect: unexpected };
  const definitions = productionModules({ root, windows: false });
  const paths = Object.fromEntries(definitions.map(definition => [definition.manifest.id, engine]));
  const controller = new AbortController();
  const contributions = productionModules({ root, windows: false, paths, editors }).map(definition => {
    const contribution = definition.contribute({ signal: controller.signal, services });
    assert.deepEqual(contribution.tools.map(tool => tool.id).sort(), [...definition.manifest.tools].sort());
    return contribution;
  });
  t.after(async () => {
    controller.abort();
    await Promise.all(contributions.map(contribution => contribution.dispose?.()));
  });
  return contributions;
}

test('shipped declarations pin every module risk and the tools that can stream jobs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-declarations-'));
  try {
    const contributions = await moduleDeclarations(root, t);
    const moduleTools = contributions.flatMap(contribution => contribution.tools);
    const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, modules: [] });
    try {
      const followable = [...host.registry.values(), ...moduleTools].filter(tool => tool.risk === 'read' && tool.jobEvents).map(tool => tool.id).sort();
      assert.deepEqual(followable, [
        'anim.job.get', 'deck.job.get', 'design.job.get', 'effect.job.get', 'fig.job.get', 'film.job.get', 'light.job.get',
        'material.job.get', 'modules.engine.job.get', 'pdf.job.get', 'photo.job.get', 'sound.job.get', 'texture.job.get', 'vector.job.get', 'video.job.get',
      ]);
      assert.deepEqual(toolRisks(moduleTools), moduleToolRisks);
      assert.deepEqual(Object.assign({}, ...contributions.map(contribution => contribution.derived)), moduleToolRisks);
    } finally { await host.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});
