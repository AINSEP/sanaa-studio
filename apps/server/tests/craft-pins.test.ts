import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import test from 'node:test';
import type { CraftRelease } from '@sanaa/contracts';
import { defaultUnpackLimits } from '../src/adapters/engines/installer.js';
import { productionModules } from '../src/composition/modules.js';

const modules = productionModules({ root: tmpdir(), windows: false });
const releases = modules.flatMap(({ engine }) => engine ? [engine.artifact as CraftRelease, ...engine.files ? [engine.files] : []] : []);

test('every pinned download fits the size it is allowed to unpack to', () => {
  assert.ok(releases.length >= modules.length);
  for (const release of releases) {
    const budget = release.limits?.unpackedBytes ?? defaultUnpackLimits.bytes;
    for (const [platform, build] of Object.entries(release.artifacts)) {
      assert.ok(build.unpackedSize <= budget, release.id + ' for ' + platform + ' unpacks to ' + build.unpackedSize + ' of ' + budget + ' bytes');
    }
  }
});

test('an editor page is the same release as the engine that runs its AI edits', () => {
  for (const { manifest, engine, editor } of modules) {
    if (!editor) continue;
    assert.equal(editor.version, engine?.artifact.version, manifest.id);
    assert.equal(editor.files.version, editor.version, manifest.id);
    assert.equal(engine?.files, editor.files, manifest.id + ' installs its editor with its engine');
  }
});
