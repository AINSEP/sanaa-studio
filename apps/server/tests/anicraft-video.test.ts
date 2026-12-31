import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { anicraftModule, anicraftRelease } from '@sanaa/anicraft';
import { anyCommandInput } from '@sanaa/anicraft/contracts';
import { documentJob } from '@sanaa/craft/document';
import { asset, craftFinalStates, craftJob, Refusal, type ModuleAsset } from '@sanaa/contracts';
import { createAnicraftEngine } from '../src/adapters/anicraft/engine.js';
import { videoJob, type VideoHost } from '../src/adapters/anicraft/video.js';
import { macSandbox, type Sandbox } from '../src/adapters/craft/sandbox.js';
import { createEngineInstaller } from '../src/adapters/engines/installer.js';
import { compose } from '../src/composition/index.js';
import { animation, video, writeFakeCraft } from './fixtures/craft-media-engine.js';

const ids = { id: '00000000-0000-4000-8000-000000000001', assetId: '00000000-0000-4000-8000-000000000002' };
const videoAssetId = '00000000-0000-4000-8000-000000000003';
const importing = { command: 'file.import_video', params: {} };

function refusalOf(input: object) {
  const parsed = anyCommandInput.safeParse({ ...ids, ...input });
  return parsed.success ? '' : parsed.error.issues.map(issue => issue.path.join('.') + ' ' + issue.message).join('\n');
}

test('video commands take a Library video, never a path, an ffmpeg program or a command that could share their FFmpeg', () => {
  assert.equal(refusalOf({ videoAssetId, steps: [importing] }), '');
  assert.equal(refusalOf({ videoAssetId, steps: [{ command: 'file.video_info', params: { step: 2 } }, importing] }), '');
  const refused: [object, RegExp][] = [
    [{ steps: [importing] }, /^videoAssetId .*need videoAssetId/m],
    [{ videoAssetId, steps: [{ command: 'doc.info', params: {} }] }, /^videoAssetId .*only for/m],
    [{ videoAssetId, steps: [{ ...importing, params: { ffmpeg: 'ffmpeg' } }] }, /^steps\.0 .*ffmpeg parameter/m],
    [{ steps: [{ command: 'layer.set_video', params: { ffmpeg: 'ffmpeg' } }] }, /^steps\.0 .*ffmpeg parameter/m],
    [{ videoAssetId, steps: [{ ...importing, params: { path: 'clip.mp4' } }] }, /^steps\.0 .*with videoAssetId/m],
    [{ videoAssetId, steps: [{ ...importing, params: { mode: 'reference' } }] }, /^steps\.0 .*Reference mode/m],
    [{ videoAssetId, steps: [importing, { command: 'file.publish', params: {} }] }, /^steps\.1 .*job of its own/m],
    [{ videoAssetId, steps: [importing, { command: 'layer.set_video', params: {} }] }, /^steps\.1 .*job of its own/m],
    [{ steps: [{ command: 'file.export_video', params: {} }] }, /^steps\.0 .*uses anim.export/m],
  ];
  for (const [input, message] of refused) assert.match(refusalOf(input), message);
});

const source = (mime: ModuleAsset['mime']) => ({ assetId: videoAssetId, mime, name: 'Clip', path: '/library/clip' }) as ModuleAsset;
const staging = { stage: async ({ name }: { name: string }) => '/job/in/' + name };

function job(host: VideoHost, mime: ModuleAsset['mime'] = 'video/mp4', steps = [importing]) {
  return videoJob({ steps, source: source(mime), signal: AbortSignal.timeout(5000) }, staging, host);
}

test('only a video import job gets FFmpeg, and only on macOS with Studio’s package installed', async () => {
  const ffmpeg = async () => '/studio/ffmpeg';
  const steps = [{ command: 'doc.info', params: {} }];
  const untouched = await job({ platform: 'darwin', ffmpeg: () => assert.fail('looked for FFmpeg') }, 'video/mp4', steps);
  assert.deepEqual(untouched, { steps });
  assert.deepEqual(await job({ platform: 'darwin', ffmpeg }, 'video/quicktime'), {
    steps: [{ command: 'file.import_video', params: { path: '/job/in/video.mov' } }],
    helper: { program: '/studio/ffmpeg', variable: 'ANICRAFT_FFMPEG' },
  });
  await assert.rejects(job({ platform: 'darwin', ffmpeg: async () => undefined }), (error: unknown) =>
    error instanceof Refusal && error.code === 'unavailable' && /needs FFmpeg.*media\.ffmpeg\.install/.test(error.message));
  await assert.rejects(job({ platform: 'linux', ffmpeg }), (error: unknown) =>
    error instanceof Refusal && error.code === 'unavailable' && /Linux sandbox cannot start FFmpeg as a second program/.test(error.message));
  await assert.rejects(job({ platform: 'win32', ffmpeg: () => assert.fail('looked for FFmpeg without confinement') }),
    (error: unknown) => error instanceof Refusal && error.code === 'unavailable' && /Windows staging sandbox/.test(error.message));
  await assert.rejects(job({ platform: 'darwin', ffmpeg }, 'image/png'), /MP4, MOV or WebM video/);
});

type Event = { args?: string[]; ffmpeg?: string; tool?: string; id?: string; params?: { path?: string; width?: number; height?: number; fps?: number } };

function recordProfile(sandbox: Sandbox, profiles: string[]): Sandbox {
  return { ...sandbox, async wrap(launch, scope) {
    const wrapped = await sandbox.wrap(launch, scope);
    profiles.push(wrapped.args[1] ?? '');
    return wrapped;
  } };
}

async function fakeStudio(root: string, profiles: string[], platform: 'linux' | 'darwin' = 'darwin') {
  const launcher = join(root, 'sandbox-launcher');
  const ffmpeg = join(root, 'ffmpeg');
  await writeFile(launcher, '#!/bin/sh\nshift 2\nexec "$@"\n', { mode: 0o755 });
  await writeFile(ffmpeg, '', { mode: 0o755 });
  const log = join(root, 'engine.jsonl');
  const { version } = anicraftRelease;
  await writeFakeCraft({ id: 'anicraft', version, executable: join(root, 'engines', 'anicraft', version, platform === 'linux' ? 'bin/anicraft-cli' : 'anicraft-cli'), log });
  const sandbox = recordProfile(macSandbox({ hidden: [root], home: root, policy: 'staging-only', work: join(root, 'work'), launcher }), profiles);
  const engine = createAnicraftEngine({ root, platform, arch: 'x64', release: anicraftRelease, confinement: { sandbox }, ffmpeg: async () => ffmpeg });
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false,
    modules: [anicraftModule({ engine })], engineInstaller: createEngineInstaller({ root, platform: platform === 'linux' ? 'linux-x64' : 'darwin-arm64' }) });
  return { host, ffmpeg, log };
}

type Host = Awaited<ReturnType<typeof compose>>;

async function value(host: Host, id: string, input: unknown) {
  const result = await host.dispatcher.call({ id, input }, 'owner');
  assert.ok(result.ok, id + ': ' + JSON.stringify(result));
  return result.value;
}

async function importFile(host: Host, bytes: Buffer, name: string) {
  const { uploadId } = await host.files.stage(bytes, { name });
  return asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name, folderId: null })).id;
}

async function runCommands(host: Host, input: { assetId: string; videoAssetId?: string; steps: object[] }) {
  const id = randomUUID();
  await value(host, 'anim.run_command', { id, ...input });
  return { id, state: await finished(host, id) };
}

async function finished(host: Host, id: string) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const state = craftJob.loose().parse(await value(host, 'anim.job.get', { id }));
    if (craftFinalStates.includes(state.state)) return state;
    await wait(10);
  }
  throw new Error('The job did not finish.');
}

test('a video import job starts the engine with Studio’s FFmpeg and a staged copy; the next job has neither',
  { skip: process.platform === 'win32' }, async context => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-anicraft-video-')));
    context.after(() => rm(root, { recursive: true, force: true }));
    const profiles: string[] = [];
    const { host, ffmpeg, log } = await fakeStudio(root, profiles);
    context.after(() => host.close());
    await value(host, 'modules.install', { id: 'anicraft' });
    const document = await importFile(host, Buffer.from(animation), 'Source.anicraft');
    const clip = await importFile(host, video, 'Clip.mp4');
    const events = async () => (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as Event);
    const imported = await runCommands(host, { assetId: document, videoAssetId: clip, steps: [importing] });
    assert.equal(imported.state.state, 'succeeded', JSON.stringify(imported.state));
    const first = await events();
    const sessions = (entries: Event[]) => entries.filter(event => event.args?.[0] === 'mcp').map(event => event.ffmpeg);
    assert.deepEqual(sessions(first), [ffmpeg]);
    assert.match(first.find(event => event.id === 'file.import_video')?.params?.path ?? '', /\/in\/video\.mp4$/);
    const allowing = () => profiles.filter(profile => profile.includes('"' + ffmpeg + '"'));
    assert.equal(allowing().length, 1);
    assert.match(allowing()[0]!, new RegExp('^\\(allow process-exec \\(literal ".*anicraft-cli"\\) \\(literal "' + ffmpeg + '"\\)\\)$', 'm'));
    assert.deepEqual(asset.parse(await value(host, 'asset.get', { id: imported.id })).provenance?.sourceIds, [document, clip]);
    const plain = await runCommands(host, { assetId: document, steps: [{ command: 'doc.info', params: {} }] });
    assert.equal(plain.state.state, 'succeeded', JSON.stringify(plain.state));
    assert.deepEqual(sessions(await events()), [ffmpeg, undefined]);
    assert.equal(allowing().length, 1);
  });

test('anim.create starts a document with file.new, runs its steps and saves it with no source file',
  { skip: process.platform === 'win32' }, async context => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-anicraft-create-')));
    context.after(() => rm(root, { recursive: true, force: true }));
    const { host, log } = await fakeStudio(root, []);
    context.after(() => host.close());
    await value(host, 'modules.install', { id: 'anicraft' });
    const id = randomUUID();
    const steps = [{ command: 'layer.new', params: { name: 'Sky' } }];
    await value(host, 'anim.create', { id, name: 'Ball', width: 64, height: 48, fps: 12, steps });
    let job = documentJob.parse(await value(host, 'anim.job.get', { id }));
    for (let attempt = 0; attempt < 500 && !craftFinalStates.includes(job.state); attempt++) {
      await wait(10);
      job = documentJob.parse(await value(host, 'anim.job.get', { id }));
    }
    assert.equal(job.state, 'succeeded', JSON.stringify(job));
    assert.equal(job.assetId, null);
    const events = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as Event);
    const commands = events.filter(event => event.tool);
    assert.deepEqual(commands.map(event => event.id), ['file.new', 'layer.new', 'file.save_as']);
    assert.deepEqual(commands[0]?.params, { width: 64, height: 48, fps: 12 });
    const made = asset.parse(await value(host, 'asset.get', { id }));
    assert.equal(made.name, 'Ball.anicraft');
    assert.deepEqual(made.provenance?.sourceIds, []);
  });

test('anim.export publishes WebM using the staged destination and the same confined FFmpeg',
  { skip: process.platform === 'win32' }, async context => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-anicraft-webm-')));
    context.after(() => rm(root, { recursive: true, force: true }));
    const profiles: string[] = [];
    const { host, ffmpeg, log } = await fakeStudio(root, profiles);
    context.after(() => host.close());
    await value(host, 'modules.install', { id: 'anicraft' });
    const document = await importFile(host, Buffer.from(animation), 'Source.anicraft');
    const id = randomUUID();
    await value(host, 'anim.export', { id, assetId: document, format: 'webm', from: 0, to: 2, audio: false });
    const job = await finished(host, id);
    assert.equal(job.state, 'succeeded', JSON.stringify(job));
    const events = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as Event);
    assert.equal(events.find(event => event.args?.[0] === 'mcp')?.ffmpeg, ffmpeg);
    const command = events.find(event => event.id === 'file.export_video');
    assert.match(command?.params?.path ?? '', /\/out\/result\.webm$/);
    assert.deepEqual(command?.params, { path: command?.params?.path, from: 0, to: 2, audio: false });
    assert.equal(profiles.filter(profile => profile.includes('"' + ffmpeg + '"')).length, 1);
    const exported = asset.parse(await value(host, 'asset.get', { id }));
    assert.equal(exported.mime, 'video/webm');
    assert.deepEqual(exported.provenance?.sourceIds, [document]);
  });

test('unsupported hosts explain where to run video commands without looking up FFmpeg', async () => {
  for (const platform of ['win32', 'freebsd'] as const) {
    await assert.rejects(job({ platform, ffmpeg: () => assert.fail('unexpected FFmpeg lookup') }),
      /file\.import_video.*on macOS only.*Run .*on macOS.*media\.ffmpeg\.install/);
  }
});

test('Linux job replies explain how to run video import, video info and WebM export',
  { skip: process.platform === 'win32' }, async context => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-anicraft-linux-')));
    context.after(() => rm(root, { recursive: true, force: true }));
    const { host } = await fakeStudio(root, [], 'linux');
    context.after(() => host.close());
    await value(host, 'modules.install', { id: 'anicraft' });
    const assetId = await importFile(host, Buffer.from(animation), 'Source.anicraft');
    const clip = await importFile(host, video, 'Clip.mp4');
    for (const command of ['file.import_video', 'file.video_info', 'file.export_video']) {
      const id = randomUUID();
      if (command === 'file.export_video') await value(host, 'anim.export', { id, assetId, format: 'webm' });
      else await value(host, 'anim.run_command', { id, assetId, videoAssetId: clip, steps: [{ command, params: {} }] });
      const result = await finished(host, id);
      assert.equal(result.state, 'failed');
      assert.equal(result.code, 'unavailable');
      assert.ok(result.message?.startsWith(command), result.message ?? command);
      assert.match(result.message ?? '', /Linux sandbox.*Run .*on macOS.*media\.ffmpeg\.install/);
    }
  });
