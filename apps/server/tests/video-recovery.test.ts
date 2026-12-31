import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { localTracePath, openTrace } from '@sanaa/trace-sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { job, ok } from '@sanaa/contracts';
import { createInstaller } from '../src/adapters/media/installer.js';
import { probeAudio } from '../src/adapters/media/audio.js';
import { runProcess } from '../src/adapters/media/process.js';
import { operation } from '../src/errors.js';
import { compose } from '../src/composition/index.js';

type Host = Awaited<ReturnType<typeof compose>>;

async function poster(host: Host, assetId: string) {
  const id = randomUUID();
  const start = await host.dispatcher.call({ id: 'video.poster', input: { id, assetId, atMs: 0 } }, 'owner');
  if (!start.ok) return { state: 'failed', ...start };
  const signal = AbortSignal.timeout(10000);
  for (;;) {
    const result = await host.dispatcher.call({ id: 'video.job.get', input: { id } }, 'owner');
    assert.ok(result.ok);
    const current = job.parse(result.value);
    if (current.state === 'failed' || current.state === 'succeeded') return current;
    await delay(30, undefined, { signal });
  }
}

async function save(host: Host, bytes: Buffer) {
  const name = 'clip.mp4';
  const { uploadId } = await host.files.stage(bytes, { name });
  const id = randomUUID();
  await host.library.import({ id, uploadId, name, folderId: null });
  return id;
}

type PosterJob = Awaited<ReturnType<typeof poster>>;
/** Every failed poster left one incident with a span, and says what the person can do. */
async function incidentChecks(context: TestContext, { db, rows, results }: {
  db: DatabaseSync; rows: Record<string, unknown>[]; results: Record<string, PosterJob> }) {
  await context.test('each failure has one linked incident', () => {
    assert.equal(rows.length, 5, JSON.stringify(rows));
    for (const row of rows) assert.ok(db.prepare('SELECT 1 FROM spans WHERE span_id = ?').get(String(row.span_id)));
    assert.doesNotMatch(JSON.stringify(rows), /clip.mp4|studio-poster-/);
    assert.match(JSON.stringify(rows), /SIGXFSZ/);
    assert.match(JSON.stringify(rows), /FFmpeg and ffprobe/);
  });
  for (const [reason, result] of Object.entries(results)) {
    await context.test(reason, () => {
      assert.equal(result.state, 'failed');
      assert.match(result.errorId ?? '', /^ERR-/, JSON.stringify(result));
      assert.match(result.message ?? '', /check|try again|open video setup/i);
    });
  }
}

if (process.platform !== 'win32') test('video job recovery with real media', async context => {
  const root = await mkdtemp(join(tmpdir(), 'studio-poster-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const binaries = await createInstaller({ path: process.env.PATH ?? '', windows: false }).discover();
  assert.ok(binaries.ffmpeg && binaries.ffprobe);
  const ffmpeg = join(root, 'ffmpeg');
  const clip = join(root, 'clip.mp4');
  await promisify(execFile)(binaries.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=s=32x32', '-frames:v', '2', '-c:v', 'mpeg4', clip], { timeout: 10000 });
  const bytes = await readFile(clip);
  await symlink(binaries.ffprobe, join(root, 'ffprobe'));
  const path = localTracePath(root);
  const trace = await openTrace({ settings: { path, scenario: 'poster', commit: 'fixture', local: true } });
  assert.ok(trace?.local);
  const host = await compose({ observability: trace.observability, trace: trace.local, root, path: root, windows: false, pid: process.pid, parentPid: process.pid });
  context.after(async () => { await host.close(); await trace.close(); });
  const command = binaries.ffprobe;
  await context.test('missing audio stream', async () => {
    const result = await operation(host.errors, { name: 'fixture.audio', work: async () =>
      ok(await probeAudio({ run: runProcess, command, path: clip, mime: 'audio/mp4', signal: AbortSignal.timeout(5000) })) });
    assert.ok(!result.ok && result.errorId);
    assert.match(result.message, /check|try again/i);
  });
  const id = await save(host, bytes);
  const missing = await poster(host, id);
  // The kernel stops the real encoder on its first output write. Discovery only writes to pipes.
  await symlink(binaries.ffmpeg, ffmpeg + '.real');
  await writeFile(ffmpeg, '#!/bin/sh\nulimit -c 0\nulimit -f 0\nexec "$0.real" "$@"\n', { mode: 0o700 });
  const crash = await poster(host, id);
  await unlink(ffmpeg);
  await symlink(binaries.ffmpeg, ffmpeg);
  const cut = await save(host, bytes.subarray(0, 128));
  const truncated = await poster(host, cut);
  const damaged = Buffer.from(bytes);
  damaged.fill(0, 40);
  const corrupt = await poster(host, await save(host, damaged));
  assert.equal((await poster(host, id)).state, 'succeeded');
  assert.deepEqual(await readFile(host.library.locate(await host.library.get(id)).path), bytes);
  const db = new DatabaseSync(path, { readOnly: true });
  context.after(() => db.close());
  const rows = db.prepare('SELECT operation, message, span_id FROM errors').all();
  await incidentChecks(context, { db, rows, results: { missing, crash, truncated, corrupt } });
});
