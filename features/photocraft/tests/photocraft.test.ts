import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { z } from 'zod';
import { moduleManifest, Refusal, type ModuleImage, type ModuleServices } from '@sanaa/contracts';
import { adjustInput, commandIds, commandParams, cropInput, exportInput, maxSide, resizeInput, runCommandInput, typedCommandInput } from '../contracts.js';
import { photocraftEditor, photocraftEngineArtifact, photocraftManifest, photocraftModule, type PhotoEngine } from '../index.js';
import { trackInspections } from '../src/inspections.js';
import { adjustPlan, commandPlan, cropPlan, outputName, resizePlan } from '../src/plan.js';
import { createPhotoRunner } from '../src/runner.js';
import { fakePhotoEngine, pngBytes, pngSize } from '../testing/index.js';
import { photoCopy } from '../ui/copy.js';
import { blocked, editSize, engineReady, inspectedSize, previewFilter, progressData } from '../ui/view-model.js';

const image: ModuleImage = { assetId: randomUUID(), name: 'Beach.png', path: '/library/blob', mime: 'image/png', width: 400, height: 300 };
const target = () => ({ id: randomUUID(), assetId: image.assetId });
const refused = (work: () => unknown, code: string) => assert.throws(work, (error: unknown) => error instanceof Refusal && error.code === code);
const copy = photoCopy(key => key);

test('the manifest is plain JSON that satisfies the module contract and names every tool, the editor page and the Adjust panel', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(photocraftManifest)), photocraftManifest);
  const manifest = moduleManifest.parse(photocraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId]), [['/modules/photocraft/editor', 'photocraft']]);
  assert.equal(manifest.routes[0]?.editor?.version, photocraftEngineArtifact.version);
  assert.equal(photocraftEditor.files.version, photocraftEngineArtifact.version);
  assert.deepEqual(manifest.slots.map(slot => [slot.slotId, slot.viewKey]), [['canvas.inspector', 'photocraft.adjust']]);
  assert.ok(manifest.tools.every(id => id.startsWith('photo.')));
});

test('without an engine adapter, or with an engine that is not installed, the module refuses to activate as unavailable', () => {
  const context = { signal: new AbortController().signal, services: {} as ModuleServices };
  refused(() => photocraftModule().contribute(context), 'unavailable');
  refused(() => photocraftModule({ engine: fakePhotoEngine({ installed: false }).engine }).contribute(context), 'unavailable');
});

test('removing the module aborts an inspection in flight and waits for it to settle', async () => {
  let settled = false;
  const engine: PhotoEngine = {
    ...fakePhotoEngine().engine,
    inspect: request => new Promise((_resolve, reject) => {
      request.signal.addEventListener('abort', () => setTimeout(() => { settled = true; reject(request.signal.reason); }, 20), { once: true });
    }),
  };
  const tracker = trackInspections(engine, new AbortController().signal);
  const source = { path: '/library/blob', mime: 'image/png' };
  const running = tracker.engine.inspect({ source, signal: new AbortController().signal });
  const outcome = running.then(() => 'resolved', (error: unknown) => error instanceof Refusal ? error.code : 'other');
  await tracker.dispose();
  assert.equal(settled, true, 'dispose waited for the engine to let go.');
  assert.equal(await outcome, 'unavailable');
  await assert.rejects(tracker.engine.inspect({ source, signal: new AbortController().signal }), (error: unknown) => error instanceof Refusal && error.code === 'unavailable');
});

test('every tool input and command schema converts to JSON Schema', () => {
  for (const schema of [adjustInput, cropInput, resizeInput, exportInput, runCommandInput, ...Object.values(commandParams)]) {
    assert.equal(typeof z.toJSONSchema(schema, { io: 'input' }), 'object');
  }
});

test('adjust maps the sliders to engine steps and refuses an edit that changes nothing', () => {
  const plan = adjustPlan(adjustInput.parse({ ...target(), brightness: 20, saturation: -30 }), image);
  assert.deepEqual(plan.steps.map(step => step.command), ['image.adjustments.brightnessContrast', 'image.adjustments.hueSaturation']);
  assert.equal(plan.format, 'png');
  refused(() => adjustPlan(adjustInput.parse(target()), image), 'invalid_input');
  assert.equal(adjustInput.safeParse({ ...target(), brightness: 101 }).success, false);
});

test('crop must fit inside the source image and resize is bounded by side and pixel count', () => {
  assert.deepEqual(cropPlan(cropInput.parse({ ...target(), x: 100, y: 50, width: 300, height: 250 }), image).steps[0]?.params, { x: 100, y: 50, width: 300, height: 250 });
  refused(() => cropPlan(cropInput.parse({ ...target(), x: 101, y: 0, width: 300, height: 10 }), image), 'invalid_input');
  refused(() => cropPlan(cropInput.parse({ ...target(), x: 0, y: 0, width: 10, height: 301 }), image), 'invalid_input');
  assert.equal(cropInput.safeParse({ ...target(), x: -1, y: 0, width: 10, height: 10 }).success, false);
  assert.equal(cropInput.safeParse({ ...target(), x: 0, y: 0, width: 0, height: 10 }).success, false);
  assert.equal(resizePlan(resizeInput.parse({ ...target(), width: 1, height: 1 }), image).steps[0]?.command, 'image.imageSize');
  assert.equal(resizeInput.safeParse({ ...target(), width: maxSide + 1, height: 10 }).success, false);
  assert.equal(resizeInput.safeParse({ ...target(), width: 10.5, height: 10 }).success, false);
  assert.equal(resizePlan(resizeInput.parse({ ...target(), width: maxSide, height: maxSide }), image).steps[0]?.command, 'image.imageSize');
});

test('run_command accepts only listed command IDs with their own parameters', () => {
  const ok = (command: string, params: unknown) => runCommandInput.safeParse({ ...target(), command, params }).success;
  assert.equal(ok('image.adjustments.invert', {}), true);
  assert.equal(ok('image.adjustments.exposure', { exposure: 1 }), true);
  assert.equal(ok('file.open', {}), false, 'Unlisted IDs are refused.');
  assert.equal(ok('image.adjustments.invert', { target: 'layer' }), false, 'Unlisted parameters are refused.');
  assert.equal(ok('image.adjustments.brightnessContrast', { brightness: 500, contrast: 0 }), false, 'Out-of-range values are refused.');
  assert.equal(ok('image.crop', { x: 0, y: 0, width: 10, height: 10, deleteCroppedPixels: false }), false);
  refused(() => commandPlan(typedCommandInput.parse({ ...target(), command: 'image.crop', params: { x: 0, y: 0, width: 500, height: 10 } }), image), 'invalid_input');
  assert.ok(commandIds.length > 0 && commandIds.every(id => !/open|save|export|script|plugin/i.test(id)));
});

test('a new asset is named after its source and its format', () => {
  const plan = adjustPlan(adjustInput.parse({ ...target(), contrast: 10 }), { ...image, mime: 'image/jpeg', name: 'Beach.jpeg' });
  assert.equal(outputName('Beach.jpeg', plan), 'Beach-adjusted.jpg');
});

test('the fake engine writes valid PNG bytes of the requested size', () => {
  const bytes = pngBytes(3, 2);
  assert.deepEqual(pngSize(bytes), { width: 3, height: 2 });
  const data = bytes.subarray(bytes.indexOf('IDAT') + 4, bytes.indexOf('IEND') - 8);
  assert.equal(inflateSync(data).length, 2 * (1 + 3 * 3));
  assert.equal(pngSize(Buffer.from('not a png')), undefined);
});

test('edit defaults prefer the engine-oriented size over the stored Library probe', () => {
  const stored = { width: 40, height: 30 };
  assert.deepEqual(editSize(stored, { width: 30, height: 40 }), { width: 30, height: 40 });
  assert.deepEqual(editSize(stored), stored);
  assert.deepEqual(inspectedSize({ assetId: 'a', mime: 'image/png', width: 30, height: 40 }), { width: 30, height: 40 });
  assert.equal(inspectedSize({ width: '30', height: 40 }), undefined);
});

test('the panel view model previews locally and explains why actions are off', () => {
  assert.equal(previewFilter({ brightness: 0, contrast: 0, saturation: 0 }), 'brightness(1.00) contrast(1.00) saturate(1.00)');
  assert.equal(previewFilter({ brightness: 50, contrast: -50, saturation: -100 }), 'brightness(1.50) contrast(0.50) saturate(0.00)');
  const selected = { layerId: randomUUID(), assetId: image.assetId, missing: false };
  assert.equal(blocked({ copy }), copy.noImage);
  assert.equal(blocked({ image: { ...selected, missing: true }, ready: true, copy }), copy.missing);
  assert.equal(blocked({ image: selected, copy }), copy.checking);
  assert.equal(blocked({ image: selected, ready: false, copy }), copy.unavailable);
  assert.equal(blocked({ image: selected, ready: true, copy }), undefined);
  assert.equal(engineReady(undefined), false);
  assert.equal(engineReady({ status: { ready: true, engine: { id: 'x', version: '1' } }, catalog: '0.24.6', commands: [], next: null }), true);
  const job = { id: randomUUID(), assetId: image.assetId, operation: 'photo.adjust', state: 'running' as const, progress: 0.5, resultAssetIds: [], notices: [], message: null, errorId: null, updatedAt: 1, engineOutput: null };
  assert.equal(blocked({ image: selected, ready: true, job, copy }), copy.running);
  assert.deepEqual([progressData(job, copy).status, progressData(job, copy).progress], ['running', 50]);
  const failed = { ...job, state: 'failed' as const, message: 'Edit failed.', errorId: 'ERR-1234' };
  assert.equal(progressData(failed, copy).detail, 'Edit failed. Error reference: ERR-1234');
  assert.equal(progressData({ ...job, state: 'succeeded', progress: 1 }, copy).title, copy.done);
});

test('the runner forwards the request flag and records output IDs and filing notices', async () => {
  const notice = 'A filing notice.';
  const saved: unknown[] = [];
  const services: ModuleServices = {
    library: {
      read: async () => { throw new Error('Unexpected Library read'); },
      publishMany: async ({ outputs, stripMetadata }) => {
        saved.push(stripMetadata);
        return { resultAssetIds: outputs.map(output => output.id), notices: [notice] };
      },
    },
    staging: async () => ({ directory: '/staging', dispose: async () => {} }),
    report: () => { throw new Error('Unexpected PhotoCraft failure'); },
  };
  const engine = { ...fakePhotoEngine().engine, run: async () => ({ width: image.width, height: image.height }) };
  const { signal } = new AbortController();
  const runner = createPhotoRunner({ engine, services, signal, clock: Date.now });
  const plan = adjustPlan(adjustInput.parse({ ...target(), contrast: 10, stripMetadata: false }), image);
  try {
    runner.start(plan, image);
    await setImmediate();
    assert.deepEqual(saved, [false]);
    assert.deepEqual(runner.get(plan.id).resultAssetIds, [plan.id]);
    assert.deepEqual(runner.get(plan.id).notices, [notice]);
  } finally { await runner.dispose(); }
});
