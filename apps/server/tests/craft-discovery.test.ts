import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { effectcraftRelease } from '@sanaa/effectcraft';
import { createEffectcraftEngine } from '../src/adapters/effectcraft/engine.js';
import { unconfined } from '../src/adapters/craft/sandbox.js';

const posix = { skip: process.platform === 'win32' };

test('a managed engine file that links outside its version folder is refused before any launch', posix, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-discovery-')));
  const outside = join(root, 'elsewhere', 'effectcraft-cli');
  const folder = join(root, 'engines', effectcraftRelease.id, effectcraftRelease.version);
  try {
    await mkdir(join(root, 'elsewhere'), { recursive: true });
    await mkdir(folder, { recursive: true });
    await writeFile(outside, '#!/bin/sh\necho launched > "' + join(root, 'launched') + '"\n');
    await chmod(outside, 0o755);
    await symlink(outside, join(folder, 'effectcraft-cli'));
    const engine = createEffectcraftEngine({ root, platform: 'darwin', arch: 'arm64', release: effectcraftRelease, confinement: { sandbox: unconfined() } });
    const status = await engine.status(AbortSignal.timeout(5000));
    assert.deepEqual(status, { ready: false, message: 'The installed engine file points outside its engine folder. Remove and reinstall the engine.' });
    await assert.rejects(engine.launch(), { code: 'unavailable', message: /outside its engine folder/ });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a managed engine file linked to a sibling inside its version folder still resolves', posix, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-discovery-')));
  const folder = join(root, 'engines', effectcraftRelease.id, effectcraftRelease.version);
  try {
    await mkdir(join(folder, 'bin'), { recursive: true });
    await writeFile(join(folder, 'bin', 'real'), '#!/bin/sh\nexit 3\n');
    await chmod(join(folder, 'bin', 'real'), 0o755);
    await symlink(join(folder, 'bin', 'real'), join(folder, 'effectcraft-cli'));
    const engine = createEffectcraftEngine({ root, platform: 'darwin', arch: 'arm64', release: effectcraftRelease, confinement: { sandbox: unconfined() } });
    const status = await engine.status(AbortSignal.timeout(10_000));
    assert.equal(status.ready, false);
    assert.doesNotMatch('message' in status ? status.message : '', /outside its engine folder/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
