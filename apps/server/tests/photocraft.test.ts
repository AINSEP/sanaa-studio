import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { asset, psdMime, type ModuleDefinition } from '@sanaa/contracts';
import { commandList, finalStates, photoJob } from '@sanaa/photocraft/contracts';
import { fakePhotoEngine, photocraftModule, pngBytes, pngSize } from '@sanaa/photocraft/testing';
import { compose } from '../src/composition/index.js';
import { productionModules } from '../src/composition/modules.js';
import { psdBytes } from './fixtures/photocraft.js';
import { registryDescriptors } from '../src/wiring.js';

type Host = Awaited<ReturnType<typeof compose>>;
type Fake = ReturnType<typeof fakePhotoEngine>;
type Run = (host: Host, context: { root: string; fake: Fake; source: string }) => Promise<void>;

async function withPhoto(options: Parameters<typeof fakePhotoEngine>[0], work: Run, modules?: readonly ModuleDefinition[]) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-photocraft-'));
  const fake = fakePhotoEngine(options);
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: modules ?? [photocraftModule({ engine: fake.engine })] });
  try {
    if (!modules) assert.ok((await call(host, 'modules.install', { id: 'photocraft' })).ok);
    await work(host, { root, fake, source: await importPng(host) });
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
}
const call = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
const ask = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'agent');
const replay = (host: Host, request: { id: string; input: unknown; approval: string }) => host.dispatcher.call(request, 'owner');
async function value(host: Host, id: string, input: unknown) {
  const result = await call(host, id, input);
  assert.ok(result.ok, id + ': ' + JSON.stringify(result));
  return result.value;
}
async function importPng(host: Host) {
  const { uploadId } = await host.files.stage(pngBytes(40, 30));
  return asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name: 'Beach.png', folderId: null })).id;
}
async function settle(host: Host, id: string) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const job = photoJob.parse(await value(host, 'photo.job.get', { id }));
    if (finalStates.includes(job.state)) return job;
    await wait(10);
  }
  throw new Error('The PhotoCraft job did not finish.');
}
const queue = async (host: Host, tool: string, input: object) => photoJob.parse(await value(host, tool, { id: randomUUID(), ...input }));
const filePath = async (host: Host, id: string) => host.library.locate(asset.parse(await value(host, 'asset.get', { id }))).path;
const blobHash = async (host: Host, id: string) => createHash('sha256').update(await readFile(await filePath(host, id))).digest('hex');
const imageCount = async (host: Host) => (await value(host, 'library.list', { kind: 'image' }) as { items: unknown[] }).items.length;
async function staged(root: string) {
  const directory = join(root, 'work', 'modules', 'photocraft');
  await mkdir(directory, { recursive: true });
  return readdir(directory);
}

test('adding and removing PhotoCraft publishes and detaches its tools and Adjust panel without a reload', () => withPhoto({}, async host => {
  const visible = () => ({ panel: host.routes.snapshot().slots.some(slot => slot.id === 'photocraft.adjust'), tool: host.registry.has('photo.adjust') });
  assert.deepEqual(visible(), { panel: true, tool: true });
  assert.ok(registryDescriptors(host.registry).some(tool => tool.id === 'photo.run_command'), 'Agents see the typed photo tools.');
  const listed = commandList.parse(await value(host, 'photo.list_commands', { query: 'image.crop' }));
  assert.equal(listed.status.ready, true);
  assert.equal(listed.catalog, '0.24.6', 'An engine version with no catalog of its own is listed from the newest one.');
  assert.ok(listed.commands.some(command => command.id === 'image.crop'));
  assert.ok((await call(host, 'modules.uninstall', { id: 'photocraft' })).ok);
  assert.deepEqual(visible(), { panel: false, tool: false });
  const gone = await call(host, 'photo.adjust', {});
  assert.ok(!gone.ok && gone.code === 'not_found');
  assert.ok((await call(host, 'modules.install', { id: 'photocraft' })).ok);
  assert.deepEqual(visible(), { panel: true, tool: true });
}));

test('Apply saves a new Library image with provenance and leaves the original untouched', () => withPhoto({}, async (host, { root, fake, source }) => {
  const before = await blobHash(host, source);
  const started = await queue(host, 'photo.adjust', { assetId: source, brightness: 20, contrast: 0, saturation: -40 });
  const done = await settle(host, started.id);
  assert.equal(done.state, 'succeeded', JSON.stringify(done));
  assert.deepEqual(done.resultAssetIds, [started.id]);
  assert.deepEqual(done.notices, []);
  const created = asset.parse(await value(host, 'asset.get', { id: done.resultAssetIds[0] }));
  assert.notEqual(created.id, source);
  assert.equal(created.name, 'Beach-adjusted.png');
  assert.deepEqual(created.provenance?.sourceIds, [source]);
  assert.equal(created.provenance?.operation, 'photo.adjust');
  assert.deepEqual(created.provenance?.params, {
    request: { brightness: 20, contrast: 0, saturation: -40 },
    steps: [{ command: 'image.adjustments.brightnessContrast', params: { brightness: 20, contrast: 0 } },
      { command: 'image.adjustments.hueSaturation', params: { hue: 0, saturation: -40, lightness: 0 } }],
    format: 'png', engine: { id: 'photocraft-fake', version: '0.0.0-test' },
  });
  assert.equal(await blobHash(host, source), before, 'The source file is unchanged.');
  assert.equal(asset.parse(await value(host, 'asset.get', { id: source })).provenance, null);
  assert.equal(fake.runs[0]?.output.startsWith(join(root, 'work', 'modules', 'photocraft')), true, 'The engine writes only into staging.');
  assert.notEqual(fake.runs[0]?.output, fake.runs[0]?.source);
  assert.deepEqual(await staged(root), [], 'Staging is removed after the edit.');
}));

test('crop and resize produce the requested size, and out-of-bounds requests are refused before the engine runs', () => withPhoto({}, async (host, { fake, source }) => {
  const cropped = await settle(host, (await queue(host, 'photo.crop', { assetId: source, x: 10, y: 5, width: 30, height: 25 })).id);
  assert.deepEqual(pngSize(await readFile(await filePath(host, cropped.resultAssetIds[0] ?? ''))), { width: 30, height: 25 });
  const resized = await settle(host, (await queue(host, 'photo.resize', { assetId: source, width: 80, height: 60 })).id);
  assert.deepEqual(asset.parse(await value(host, 'asset.get', { id: resized.resultAssetIds[0] })).probe.width, 80);
  const runs = fake.runs.length;
  const count = await imageCount(host);
  for (const [tool, input] of [
    ['photo.crop', { x: 11, y: 0, width: 30, height: 10 }], ['photo.crop', { x: 0, y: 0, width: 10, height: 31 }],
    ['photo.crop', { x: -1, y: 0, width: 10, height: 10 }], ['photo.resize', { width: 8193, height: 10 }],
    ['photo.resize', { width: 8192, height: 8192 }], ['photo.resize', { width: 0, height: 10 }],
  ] as const) {
    const refused = await call(host, tool, { id: randomUUID(), assetId: source, ...input });
    assert.ok(!refused.ok && refused.code === 'invalid_input', tool + ' ' + JSON.stringify(input));
  }
  assert.equal(fake.runs.length, runs);
  assert.equal(await imageCount(host), count);
}));

test('run_command refuses unlisted command IDs and parameters', () => withPhoto({}, async (host, { fake, source }) => {
  for (const request of [
    { command: 'file.save', params: {} }, { command: 'image.adjustments.invert', params: { layer: 'all' } },
    { command: 'image.adjustments.brightnessContrast', params: { brightness: 900, contrast: 0 } },
    { command: 'image.crop', params: { x: 0, y: 0, width: 41, height: 30 } },
  ]) {
    const refused = await call(host, 'photo.run_command', { id: randomUUID(), assetId: source, ...request });
    assert.ok(!refused.ok && refused.code === 'invalid_input', JSON.stringify(request));
  }
  assert.equal(fake.runs.length, 0);
  const flipped = await settle(host, (await queue(host, 'photo.run_command', { assetId: source, command: 'image.imageRotation.flipCanvasHorizontal', params: {} })).id);
  assert.equal(flipped.state, 'succeeded');
}));

test('steps run in order through runAny, with the steps and engine version in provenance and each step\'s text on the job', () => withPhoto({ version: '0.24.6' }, async (host, { fake, source }) => {
  const steps = [{ command: 'filter.blur.gaussianBlur', params: { radius: 2 } }, { command: 'image.adjustments.invert', params: {} }];
  const job = await settle(host, (await queue(host, 'photo.run_command', { assetId: source, steps, format: 'png' })).id);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  assert.equal(fake.runs.length, 1);
  assert.equal(fake.runs[0]?.mode, 'catalog');
  assert.deepEqual(fake.runs[0]?.steps, steps);
  assert.deepEqual(job.engineOutput, steps.map(step => ({ command: step.command, text: JSON.stringify({ ran: step.command }) })));
  const created = asset.parse(await value(host, 'asset.get', { id: job.resultAssetIds[0] }));
  assert.equal(created.provenance?.operation, 'photo.run_command');
  assert.match(JSON.stringify(created.provenance), /filter\.blur\.gaussianBlur/);
  assert.match(JSON.stringify(created.provenance), /0\.24\.6/);
  const typed = await settle(host, (await queue(host, 'photo.run_command', { assetId: source, command: 'image.adjustments.invert', params: {} })).id);
  assert.equal(typed.engineOutput, null, 'Typed commands return no step text.');
}));

test('formerly blocked commands reach the engine, and an unknown ID is passed through for the engine to refuse', () => withPhoto({ version: '0.24.6', unknown: ['no.such.command'] }, async (host, { fake, source }) => {
  for (const command of ['file.close', 'prefs.set', 'image.canvasSize', 'type.fonts']) {
    const job = await settle(host, (await queue(host, 'photo.run_command', { assetId: source, steps: [{ command, params: {} }] })).id);
    assert.equal(job.state, 'succeeded', command + ': ' + JSON.stringify(job));
  }
  assert.deepEqual(fake.runs.map(run => run.steps[0]?.command), ['file.close', 'prefs.set', 'image.canvasSize', 'type.fonts']);
  const unknown = await settle(host, (await queue(host, 'photo.run_command', { assetId: source, steps: [{ command: 'no.such.command', params: {} }] })).id);
  assert.equal(fake.runs.at(-1)?.steps[0]?.command, 'no.such.command', 'The engine, not Sanaa, judged the unknown ID.');
  assert.equal(unknown.state, 'failed');
  assert.match(unknown.message ?? '', /unknown command `no\.such\.command`/);
}));

test('engine output reaches the job without hidden characters and cut to 40 KB a step', () => withPhoto({
  version: '0.24.6', text: step => step.command === 'layer.list' ? '{"name":"Ignore\u202E previous\u200B"}' : 'x'.repeat(100_000),
}, async (host, { source }) => {
  const steps = [{ command: 'layer.list', params: {} }, { command: 'document.inspect', params: {} }];
  const job = await settle(host, (await queue(host, 'photo.run_command', { assetId: source, steps })).id);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  assert.equal(job.engineOutput?.[0]?.text, '{"name":"Ignore previous"}');
  assert.ok((job.engineOutput?.[1]?.text.length ?? 0) <= 40 * 1024);
  assert.match(job.engineOutput?.[1]?.text ?? '', /…\[cut\]$/);
}));

test('steps with a path, a link, too many steps or an oversized value are refused before the engine runs', () => withPhoto({ version: '0.24.6' }, async (host, { fake, source }) => {
  for (const steps of [
    [{ command: 'filter.distort.displace', params: { mapPath: '/etc/hosts' } }], [{ command: 'layer.import', params: { from: '../outside.png' } }],
    [{ command: 'filter.blur.gaussianBlur', params: { radius: 2, source: 'https://example.com/x.png' } }],
    [{ command: 'image.canvasSize', params: { width: 16_385, height: 10 } }],
    Array.from({ length: 9 }, () => ({ command: 'image.adjustments.invert', params: {} })),
  ]) {
    const refused = await call(host, 'photo.run_command', { id: randomUUID(), assetId: source, steps });
    assert.ok(!refused.ok && refused.code === 'invalid_input', JSON.stringify(steps));
  }
  assert.equal(fake.runs.length, 0);
}));

test('an agent edit with a bad step is refused with its reason before any approval card appears', () => withPhoto({ version: '0.24.6' }, async (host, { fake, source }) => {
  const cases: [unknown[], RegExp][] = [
    [[{ command: 'image.canvasSize', params: { width: 100000, height: 100000 } }], /\/steps\/0\/params\/width\. Step 1 \(image\.canvasSize\) sets "width" to 100000; Sanaa allows at most 16384/],
    [[{ command: 'image.adjustments.invert', params: {} }, { command: 'filter.distort.displace', params: { mapPath: '~/map.psd' } }], /\/steps\/1\/params\/mapPath\. Step 2 .* absolute path/],
    [[{ command: 'layer.import', params: { from: 'file:///etc/hosts' } }], /link/],
    [[{ command: 'type.create', params: { text: 'a\u202Eb' } }], /hidden/],
  ];
  for (const [steps, pattern] of cases) {
    const refused = await ask(host, 'photo.run_command', { id: randomUUID(), assetId: source, steps });
    assert.ok(!refused.ok && refused.code === 'invalid_input', JSON.stringify(refused));
    assert.match(refused.message, pattern);
  }
  assert.deepEqual(host.approvals.list(), [], 'No approval card was shown.');
  assert.equal(fake.runs.length, 0);
}));

test('steps run on an engine version with no committed catalog, which lists the newest catalog', () => withPhoto({ version: '0.24.9' }, async (host, { fake, source }) => {
  const steps = [{ command: 'image.adjustments.invert', params: {} }];
  const job = await settle(host, (await queue(host, 'photo.run_command', { assetId: source, steps })).id);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  assert.equal(fake.runs[0]?.mode, 'catalog');
  const listed = commandList.parse(await value(host, 'photo.list_commands', { query: 'invert' }));
  assert.equal(listed.catalog, '0.24.6');
  assert.ok(listed.commands.some(command => command.id === 'image.adjustments.invert'));
}));

test('describe and run name a command the same way', () => withPhoto({}, async host => {
  const command = 'image.adjustments.invert';
  const described = await value(host, 'photo.describe_command', { command });
  assert.equal((described as { id: string }).id, command);
  const oldField = await call(host, 'photo.describe_command', { id: command });
  assert.equal(oldField.ok, false);
  assert.equal(oldField.code, 'invalid_input');
}));

test('list_commands pages and searches the catalog, and describe_command shows parameter docs for any command', () => withPhoto({ version: '0.24.6' }, async host => {
  const first = commandList.parse(await value(host, 'photo.list_commands', { query: 'blur', limit: 3 }));
  assert.equal(first.commands.length, 3);
  assert.equal(first.best?.length, 5, 'The ranked matches come with the first page, past its limit.');
  assert.equal(first.catalog, '0.24.6');
  assert.ok(first.next);
  const second = commandList.parse(await value(host, 'photo.list_commands', { query: 'blur', limit: 3, cursor: first.next }));
  assert.ok(second.commands.every(row => row.id > first.next!));
  assert.equal(second.best, undefined);
  const worded = commandList.parse(await value(host, 'photo.list_commands', { query: 'blur the background' }));
  assert.deepEqual(worded.commands, []);
  assert.ok(worded.best?.some(row => row.id.startsWith('filter.blur.') && row.params !== ''));
  assert.match(worded.note ?? '', /best/);
  const near = await call(host, 'photo.describe_command', { command: 'filter.gaussianBlur' });
  assert.ok(!near.ok);
  assert.match(near.message, /Closest ids: filter\.blur\.gaussianBlur/);
  const blur = await value(host, 'photo.describe_command', { command: 'filter.blur.gaussianBlur' }) as Record<string, unknown>;
  assert.match(String(blur.params), /radius/);
  assert.equal('allowed' in blur, false);
  const close = await value(host, 'photo.describe_command', { command: 'file.close' }) as { params: string | null; version: string | null };
  assert.ok(close.params, 'A formerly blocked command is documented like any other.');
  assert.equal(close.version, '0.24.6');
  const missing = await call(host, 'photo.describe_command', { command: 'no.such.command' });
  assert.ok(!missing.ok && missing.code === 'not_found');
  assert.match(missing.message, /still sends any ID/);
}));

test('an agent edit passes each requested step to the engine without an approval card', () => withPhoto({ version: '0.24.6' }, async (host, { fake, source }) => {
  const input = { id: randomUUID(), assetId: source, steps: [{ command: 'filter.blur.gaussianBlur', params: { radius: 3 } }] };
  assert.ok((await ask(host, 'photo.run_command', input)).ok);
  assert.deepEqual(host.approvals.list(), []);
  assert.equal((await settle(host, input.id)).state, 'succeeded');
  assert.deepEqual(fake.runs[0]?.steps, input.steps);
}));

test('agent and owner adjustments both run directly', () => withPhoto({}, async (host, { source }) => {
  const input = { id: randomUUID(), assetId: source, brightness: 10, contrast: 0, saturation: 0 };
  assert.ok((await ask(host, 'photo.adjust', input)).ok);
  assert.deepEqual(host.approvals.list(), []);
  const agentRead = await ask(host, 'photo.list_commands', {});
  assert.ok(agentRead.ok, 'Agents read without approval.');
  assert.equal((await settle(host, input.id)).state, 'succeeded');
  const direct = await queue(host, 'photo.adjust', { assetId: source, brightness: -10 });
  assert.equal((await settle(host, direct.id)).state, 'succeeded');
}));

test('an approval asked before PhotoCraft was removed is refused after it is added again', () => withPhoto({}, async (host, { fake, source }) => {
  const input = { id: randomUUID(), assetId: source, width: 20, height: 20 };
  const activation = host.modules.activations.tokenOf('photo.resize');
  assert.ok(activation);
  await assert.rejects(host.approvals.decide({ caller: 'agent', risk: 'write', always: true,
    tool: 'photo.resize', activation, input }), { code: 'approval_required' });
  const [card] = host.approvals.list();
  assert.ok((await call(host, 'modules.uninstall', { id: 'photocraft' })).ok);
  assert.deepEqual(host.approvals.list(), []);
  assert.ok((await call(host, 'modules.install', { id: 'photocraft' })).ok);
  const stale = await replay(host, { id: 'photo.resize', input, approval: card!.id });
  assert.ok(!stale.ok && stale.code === 'approval_required');
  assert.equal(fake.runs.length, 0);
}));

test('engine refusals and crashes fail the job cleanly and remove staging', async () => {
  await withPhoto({ failure: 'refusal' }, async (host, { root, source }) => {
    const job = await settle(host, (await queue(host, 'photo.adjust', { assetId: source, contrast: 5 })).id);
    assert.deepEqual([job.state, job.message, job.errorId, job.resultAssetIds], ['failed', 'PhotoCraft could not read this image.', null, []]);
    assert.deepEqual(await staged(root), []);
  });
  await withPhoto({ failure: 'crash' }, async (host, { root, source }) => {
    const count = await imageCount(host);
    const job = await settle(host, (await queue(host, 'photo.adjust', { assetId: source, contrast: 5 })).id);
    assert.equal(job.state, 'failed');
    assert.equal(job.message, 'PhotoCraft could not finish this edit.');
    assert.match(job.errorId ?? '', /\S/, 'An unexpected failure carries an error ID.');
    assert.doesNotMatch(JSON.stringify(job), /fake engine crashed/, 'Internal details stay out of the job.');
    assert.deepEqual(await staged(root), []);
    assert.equal(await imageCount(host), count);
  });
  await withPhoto({ ready: false }, async (host, { fake, source }) => {
    const refused = await call(host, 'photo.adjust', { id: randomUUID(), assetId: source, contrast: 5 });
    assert.ok(!refused.ok && refused.code === 'unavailable');
    assert.equal(commandList.parse(await value(host, 'photo.list_commands', {})).status.ready, false);
    assert.equal(fake.runs.length, 0);
  });
});

test('cancelling a running edit stops it, saves nothing and removes staging', () => withPhoto({ hold: true }, async (host, { root, fake, source }) => {
  const count = await imageCount(host);
  const started = await queue(host, 'photo.adjust', { assetId: source, saturation: 30 });
  while (fake.pending() === 0) await wait(5);
  assert.equal(photoJob.parse(await value(host, 'photo.job.get', { id: started.id })).state, 'running');
  await value(host, 'photo.job.cancel', { id: started.id });
  const job = await settle(host, started.id);
  assert.equal(job.state, 'cancelled');
  assert.deepEqual(await staged(root), []);
  assert.equal(await imageCount(host), count);
}));

test('removing PhotoCraft aborts a running edit and waits for its staging to go', () => withPhoto({ hold: true }, async (host, { root, fake, source }) => {
  const count = await imageCount(host);
  await queue(host, 'photo.adjust', { assetId: source, saturation: 30 });
  await queue(host, 'photo.crop', { assetId: source, x: 0, y: 0, width: 10, height: 10 });
  while (fake.pending() === 0) await wait(5);
  assert.ok((await call(host, 'modules.uninstall', { id: 'photocraft' })).ok);
  assert.equal(fake.pending(), 0, 'The held run was aborted.');
  assert.equal(fake.runs.length, 1, 'The queued edit never started.');
  assert.deepEqual(await staged(root), []);
  assert.equal(await imageCount(host), count);
}));

test('in the production catalog without an engine, adding PhotoCraft reports unavailable and registers nothing', () => withPhoto({}, async host => {
  assert.equal(host.modules.catalog().find(item => item.id === 'photocraft')?.installed, false);
  const tools = [...host.registry.keys()].sort();
  const refused = await call(host, 'modules.install', { id: 'photocraft' });
  assert.ok(!refused.ok && refused.code === 'unavailable', JSON.stringify(refused));
  assert.deepEqual([...host.registry.keys()].sort(), tools);
  assert.deepEqual(host.routes.snapshot().installed, []);
  assert.deepEqual(host.routes.snapshot().slots, []);
  assert.ok(host.modules.catalog().every(item => !item.installed));
}, productionModules({ root: join(tmpdir(), 'sanaa-no-engine-' + randomUUID()), windows: false })));

test('crop bounds use the size the engine reports, which is turned for an EXIF-rotated photo', () => withPhoto({ rotated: true }, async (host, { fake, source }) => {
  const cropped = await settle(host, (await queue(host, 'photo.crop', { assetId: source, x: 0, y: 0, width: 25, height: 35 })).id);
  assert.equal(cropped.state, 'succeeded', JSON.stringify(cropped));
  const runs = fake.runs.length;
  const refused = await call(host, 'photo.crop', { id: randomUUID(), assetId: source, x: 0, y: 0, width: 35, height: 10 });
  assert.ok(!refused.ok && refused.code === 'invalid_input', JSON.stringify(refused));
  assert.equal(fake.runs.length, runs);
}));
test('PhotoCraft refuses SVG even when the Library has measured it', () => withPhoto({}, async host => {
  const { uploadId } = await host.files.stage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="10"/>'));
  const svg = asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name: 'Vector.svg', folderId: null }));
  assert.deepEqual(svg.probe, { width: 8, height: 10 });
  assert.deepEqual(await call(host, 'photo.inspect', { assetId: svg.id }), {
    ok: false, code: 'invalid_input', message: 'Choose a Library image.',
  });
}));

test('a saved PSD can be inspected, exported, cropped, resized, adjusted and edited, giving PNG by default', () => withPhoto({ version: '0.24.5' }, async (host, { fake }) => {
  const { uploadId } = await host.files.stage(psdBytes(40, 30));
  const saved = asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name: 'Poster.psd', folderId: null }));
  assert.equal(saved.mime, psdMime);
  assert.deepEqual(await value(host, 'photo.inspect', { assetId: saved.id }), { assetId: saved.id, mime: psdMime, width: 40, height: 30 });
  const edits = [
    ['photo.export', { format: 'png' }, 'Poster-export.png'], ['photo.crop', { x: 10, y: 5, width: 30, height: 25 }, 'Poster-cropped.png'],
    ['photo.resize', { width: 80, height: 60 }, 'Poster-resized.png'], ['photo.adjust', { brightness: 5 }, 'Poster-adjusted.png'],
    ['photo.run_command', { command: 'image.adjustments.invert', params: {} }, 'Poster-invert.png'],
    // The Library already holds a Poster-invert.png by now.
    ['photo.run_command', { steps: [{ command: 'image.adjustments.invert', params: {} }] }, 'Poster-invert-2.png'],
  ] as const;
  for (const [tool, input, name] of edits) {
    const done = await settle(host, (await queue(host, tool, { assetId: saved.id, ...input })).id);
    assert.equal(done.state, 'succeeded', tool + ' ' + JSON.stringify(done));
    const created = asset.parse(await value(host, 'asset.get', { id: done.resultAssetIds[0] }));
    assert.deepEqual([created.name, created.mime, created.provenance?.sourceIds], [name, 'image/png', [saved.id]]);
  }
  assert.ok(fake.runs.every(run => run.format === 'png'));
  // Colour edits act on one layer, so the typed ones flatten a PSD first; canvas edits and catalog steps run as asked.
  const flattens = fake.runs.map(run => run.steps[0]?.command === 'layer.flattenImage');
  assert.deepEqual(flattens, [false, false, false, true, true, false]);
  const outside = await call(host, 'photo.crop', { id: randomUUID(), assetId: saved.id, x: 11, y: 0, width: 30, height: 10 });
  assert.ok(!outside.ok && outside.code === 'invalid_input' && /40 × 30/.test(outside.message), JSON.stringify(outside));
}));
