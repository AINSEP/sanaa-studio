import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { exampleId } from '@sanaa/contracts';
import { documentSession } from '../src/adapters/craft/document.js';
import { extractAudio } from '../src/adapters/media/extract-audio.js';
import { runProgram } from '../src/adapters/process.js';

const exec = promisify(execFile);

for (const duration of [2, 1]) test('extracting ' + duration + 's of AAC omits the last packet’s padding', async context => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-extract-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'work', 'job');
  await mkdir(directory, { recursive: true });
  const path = join(root, 'source.mp4');
  const options = { timeout: 15_000, env: { PATH: process.env.PATH } };
  await exec('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=size=160x90:rate=30:duration=2',
    '-f', 'lavfi', '-i', 'sine=sample_rate=48000:duration=' + duration, '-c:v', 'mpeg4', '-c:a', 'aac', path], options);
  const signal = AbortSignal.timeout(30_000);
  const staging = await documentSession({ directory, signal });
  // Run the generated fixture through the real CLI independently of the desktop sandbox.
  const session: typeof staging = { ...staging, runExternal: request => runProgram({ ...request, signal }) };
  const extract = extractAudio({ root, path: process.env.PATH ?? '', windows: process.platform === 'win32' });
  const output = await extract({ signal, session, source: { assetId: exampleId, path, name: 'Source',
    mime: 'video/mp4', kind: 'video', probe: { durationMs: 2000, audioCodec: 'aac' } } });
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_entries', 'stream=sample_rate,duration_ts', '-of', 'json', output], options);
  assert.deepEqual(JSON.parse(stdout).streams, [{ sample_rate: '48000', duration_ts: 48000 * duration }]);
});
