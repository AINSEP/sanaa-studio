import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publish } from '../../../packages/ffmpeg/scripts/publish.mjs';

test('FFmpeg binaries are never published ahead of their licence', async t => {
  const work = await mkdtemp(join(tmpdir(), 'sanaa-ffmpeg-publish-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const source = join(work, 'source'), root = join(work, 'package');
  await Promise.all([mkdir(source), mkdir(root)]);
  await Promise.all(['ffmpeg', 'ffprobe'].map(name => writeFile(join(source, name), name)));
  const input = { source, root, config: './configure', target: 'test-arch',
    pin: { version: '1.0', sourceUrl: 'https://example.invalid/ffmpeg.tar.xz', sourceSha256: '0'.repeat(64) } };
  await assert.rejects(publish(input), { code: 'ENOENT' });
  await assert.rejects(access(join(root, 'bin', 'test-arch', 'ffmpeg')), 'No licence, so no binary.');
  await writeFile(join(source, 'COPYING.LGPLv2.1'), 'terms');
  await publish(input);
  assert.equal(await readFile(join(root, 'bin', 'test-arch', 'ffmpeg'), 'utf8'), 'ffmpeg');
  assert.equal(await readFile(join(root, 'COPYING.LGPLv2.1'), 'utf8'), 'terms');
  assert.match(await readFile(join(root, 'manifest.json'), 'utf8'), /"test-arch"/);
});

test('a Windows build keeps its file names and names every library it links', async t => {
  const work = await mkdtemp(join(tmpdir(), 'sanaa-ffmpeg-publish-'));
  t.after(() => rm(work, { recursive: true, force: true }));
  const source = join(work, 'source'), root = join(work, 'package');
  await Promise.all([mkdir(source), mkdir(root)]);
  await Promise.all(['ffmpeg.exe', 'ffprobe.exe', 'COPYING.LGPLv2.1'].map(name => writeFile(join(source, name), name)));
  const library = { name: 'opus', version: '2.0', license: 'BSD-3-Clause',
    sourceUrl: 'https://example.invalid/opus.tar.gz', sourceSha256: '1'.repeat(64) };
  await publish({ source, root, config: './configure', target: 'win32-x64', exe: '.exe',
    pin: { version: '1.0', sourceUrl: 'https://example.invalid/ffmpeg.tar.xz', sourceSha256: '0'.repeat(64), libraries: [library] } });
  assert.equal(await readFile(join(root, 'bin', 'win32-x64', 'ffmpeg.exe'), 'utf8'), 'ffmpeg.exe');
  const notice = await readFile(join(root, 'SOURCE.md'), 'utf8');
  assert.match(notice, /opus 2\.0 \(BSD-3-Clause\): https:\/\/example\.invalid\/opus\.tar\.gz/);
  assert.match(notice, /The win32-x64 executables/);
});
