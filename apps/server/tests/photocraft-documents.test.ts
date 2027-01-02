import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { asset, editorCapability, editorRequest, psdMime, type EditorDocument } from '@sanaa/contracts';
import { fakePhotoEngine, photocraftModule, pngBytes } from '@sanaa/photocraft/testing';
import { createLiveEditors } from '../src/adapters/editor-live/live.js';
import { createTransfers } from '../src/adapters/editor-live/transfers.js';
import { compose } from '../src/composition/index.js';

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** A 40 x 30 RGB PSD header: like PhotoCraft, the page saves whatever it opened as a PSD. */
const psdHeader = Buffer.from('38425053000100000000000000030000001e0000002800080003', 'hex');
const asPsd = (bytes: Buffer) => bytes.subarray(0, 4).toString() === '8BPS' ? bytes : Buffer.concat([psdHeader, bytes]);

function dialog(transfers: ReturnType<typeof createTransfers>) {
  /** While a box is up the editor answers only presses on its screen. The next swapped document brings one up. */
  const box = { up: false, onSwap: false, pressed: [] as unknown[] };
  const blocked = () => { if (box.up) throw new Error('PhotoCraft did not answer. Close any open dialog in the editor.'); };
  const screen = (input: unknown) => {
    const { inputs, reply } = editorRequest.screen.parse(input);
    box.pressed.push(...inputs);
    if (inputs.length) box.up = false;
    transfers.write(reply, pngBytes(4, 3));
    return {};
  };
  return { box, blocked, screen };
}

/** An editor page behind the real server-side adapter: it answers each call over the transfers, as the browser does. */
function livePage(version: string) {
  const transfers = createTransfers();
  const tabs: EditorDocument[] = [];
  const counts: (number | undefined)[] = [];
  const filed: string[] = [];
  const { box, blocked, screen } = dialog(transfers);
  const received = (transfer: string) => transfers.read(transfer)!;
  const answer = (reply: string, document: EditorDocument) => { transfers.write(reply, Buffer.from(document.bytes)); };
  const perform: Record<string, (input: unknown) => Record<string, unknown>> = {
    [editorCapability.open]: input => {
      const { transfer, name } = editorRequest.open.parse(input);
      tabs.push({ name, bytes: asPsd(received(transfer)) });
      return {};
    },
    [editorCapability.saved]: input => {
      filed.push(editorRequest.saved.parse(input).name);
      return {};
    },
    [editorCapability.screen]: screen,
    [editorCapability.save]: input => {
      blocked();
      const active = tabs.at(-1)!;
      answer(editorRequest.save.parse(input).reply, active);
      return { name: active.name };
    },
    [editorCapability.replace]: input => {
      const { transfer, name, expected, reply, stepCount } = editorRequest.replace.parse(input);
      counts.push(stepCount);
      blocked();
      const replaced = digest(tabs.at(-1)!.bytes) === expected;
      if (replaced) tabs[tabs.length - 1] = { name, bytes: received(transfer) };
      if (replaced && box.onSwap) {
        box.up = true;
        return { replaced, name, waiting: 'PhotoCraft did not answer.' };
      }
      answer(reply, tabs.at(-1)!);
      return { replaced, name: tabs.at(-1)!.name };
    },
  };
  const sessions = { routes: [], invoke: async (_token: string, call: { capabilityId: string; input: unknown }) => ({ output: perform[call.capabilityId]!(call.input) }) };
  const live = createLiveEditors({ sessions, transfers, connectMs: 1 });
  live.register({ moduleId: 'photocraft', version, bindToken: 'page', tab: 'tab' });
  return { editors: live.editors, tabs, filed, counts, box };
}

async function withEditorPage(version: string, work: (studio: Awaited<ReturnType<typeof studio_>>) => Promise<void>) {
  const studio = await studio_(version);
  try { await work(studio); }
  finally { await studio.close(); }
}

async function studio_(version: string) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-documents-'));
  const page = livePage(version);
  const modules = async (live: typeof page.editors) => [photocraftModule({
    engine: fakePhotoEngine().engine, editors: { ...live, connect: page.editors.connect },
  })];
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules });
  const call = (id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
  const value = async (id: string, input: unknown) => {
    const result = await call(id, input);
    assert.ok(result.ok, id + ': ' + JSON.stringify(result));
    return result.value;
  };
  await value('modules.install', { id: 'photocraft' });
  const { uploadId } = await host.files.stage(pngBytes(40, 30));
  const source = asset.parse(await value('asset.import', { id: randomUUID(), uploadId, name: 'Beach.png', folderId: null }));
  const stored = async (id: string) => {
    const found = asset.parse(await value('asset.get', { id }));
    return { ...found, content: await readFile(host.library.locate(found).path) };
  };
  return { page, source, call, value, stored, host, close: async () => { await host.close(); await rm(root, { recursive: true, force: true }); } };
}

test('an agent open moves Studio from the Library to PhotoCraft after the page accepts the file', () =>
  withEditorPage('0.24.6', async ({ source, host, value }) => {
    const input = { assetId: source.id };
    await value('photo.document.open', input);
    assert.deepEqual(host.navigation(), { route: '/library', version: 0 });
    const result = await host.dispatcher.call({ id: 'photo.document.open', input }, 'agent');
    assert.ok(result.ok);
    assert.deepEqual(host.navigation(), { route: '/modules/photocraft/editor', version: 1 });
  }));

test('queries return their answers without replacing the document or adding undo history', () =>
  withEditorPage('0.24.6', async ({ page, source, value, call }) => {
    await value('photo.document.open', { assetId: source.id });
    const before = page.tabs[0];
    const queries = ['type.fonts', 'layer.list'].map(command => ({ command, params: {} }));
    const answer = await value('photo.document.edit', { steps: queries });
    assert.equal(page.tabs[0], before);
    assert.deepEqual(answer, { note: 'The open document is unchanged.',
      output: queries.map(({ command }) => ({ command, text: JSON.stringify({ ran: command }) })) });
    assert.equal((await call('photo.document.revert', {})).ok, false);
    await value('photo.document.edit', { steps: [...queries, { command: 'image.adjustments.invert', params: {} }] });
    assert.notEqual(page.tabs[0], before);
    assert.deepEqual(page.counts, [3]);
    await value('photo.document.revert', {});
    assert.deepEqual(page.tabs[0]?.bytes, before?.bytes);
  }));

test('open, edit and save: one document, a picture for the model, and a new Library item beside the untouched original', () =>
  withEditorPage('0.24.6', async ({ page, source, value, stored }) => {
    const before = (await stored(source.id)).content;
    await value('photo.document.open', { assetId: source.id });
    assert.deepEqual(page.tabs.map(tab => tab.name), ['Beach.png']);

    const edited = await value('photo.document.edit', { steps: [{ command: 'image.adjustments.invert', params: {} }] });
    const [, image] = (edited as { content: { type: string; mimeType?: string; data?: string }[] }).content;
    assert.equal(image?.type, 'image');
    assert.equal(image?.mimeType, 'image/png');
    assert.equal(Buffer.from(image!.data!, 'base64').toString('latin1', 1, 4), 'PNG');
    assert.equal(page.tabs.length, 1);
    assert.deepEqual(page.filed, []);

    const { resultAssetIds } = await value('photo.document.save', { id: randomUUID() }) as { resultAssetIds: string[] };
    const saved = await stored(resultAssetIds[0]!);
    assert.notEqual(saved.id, source.id);
    assert.equal(saved.name, 'Beach.psd');
    assert.equal(saved.mime, psdMime);
    assert.deepEqual(saved.provenance?.sourceIds, [source.id]);
    assert.deepEqual((await stored(source.id)).content, before);
    assert.deepEqual(page.filed, ['Beach.png']);
  }));

test('saving the same document again takes a new name, unless the caller gave one', () =>
  withEditorPage('0.24.6', async ({ source, value, stored }) => {
    await value('photo.document.open', { assetId: source.id });
    const save = async (input: { name?: string } = {}) => {
      const { resultAssetIds } = await value('photo.document.save', { id: randomUUID(), ...input }) as { resultAssetIds: string[] };
      return (await stored(resultAssetIds[0]!)).name;
    };
    assert.equal(await save(), 'Beach.psd');
    assert.equal(await save(), 'Beach-2.psd');
    assert.equal(await save({ name: 'Beach' }), 'Beach.psd', 'A name the caller gave is not changed.');
  }));

test('a page running another engine version is refused rather than edited', () =>
  withEditorPage('0.0.1', async ({ call }) => {
    const result = await call('photo.document.look', {});
    assert.equal(result.ok, false);
    assert.match(JSON.stringify(result), /version 0\.0\.1/);
  }));

type Content = { content: { type: string; text?: string }[] };
const said = (result: unknown) => (result as Content).content[0]!.text!;
const pictured = (result: unknown) => (result as Content).content.some(part => part.type === 'image');
const invert = { steps: [{ command: 'image.adjustments.invert', params: {} }] };

test('a box in the editor is reported with a picture of the screen, and answered from the chat', () =>
  withEditorPage('0.24.6', async ({ page, source, call, value }) => {
    await value('photo.document.open', { assetId: source.id });
    page.box.up = true;
    const look = await value('photo.document.look', {});
    assert.match(said(look), /did not answer.*photo\.document\.answer/);
    assert.equal(pictured(look), true);
    const edit = await value('photo.document.edit', invert);
    assert.match(said(edit), /Nothing was changed/);
    const save = await call('photo.document.save', { id: randomUUID() });
    assert.equal(save.ok, false);
    assert.match(JSON.stringify(save), /photo\.document\.look/);

    const answered = await value('photo.document.answer', { inputs: [{ key: 'Enter' }] });
    assert.equal(pictured(answered), true);
    assert.deepEqual(page.box.pressed, [{ key: 'Enter' }]);
    assert.doesNotMatch(said(await value('photo.document.look', {})), /did not answer/);
  }));

test('an edit that opens behind a box says it was made, and is not left to be run again', () =>
  withEditorPage('0.24.6', async ({ page, source, value }) => {
    await value('photo.document.open', { assetId: source.id });
    const before = digest(page.tabs.at(-1)!.bytes);
    page.box.onSwap = true;
    const edit = await value('photo.document.edit', invert);
    assert.match(said(edit), /edit is made.*Do not run the steps again/);
    assert.equal(pictured(edit), true);
    assert.equal(page.tabs.length, 1);
    assert.notEqual(digest(page.tabs.at(-1)!.bytes), before);

    page.box.onSwap = false;
    await value('photo.document.answer', { inputs: [{ x: 2, y: 1 }] });
    await value('photo.document.revert', {});
    assert.equal(digest(page.tabs.at(-1)!.bytes), before);
  }));

test('a call with no editor page open says how to open it', async () => {
  const live = createLiveEditors({ sessions: { routes: [], invoke: async () => null } as never, transfers: createTransfers(), connectMs: 1 });
  await assert.rejects(live.editors.connect({ moduleId: 'photocraft', version: '0.24.5', signal: AbortSignal.timeout(5000) }),
    /studio\.navigate \(route "\/modules\/photocraft\/editor"\).*need no editor/);
});

test('document launches allow more steps up to ten minutes', async () => {
  const { documentTime } = await import('../src/adapters/photocraft/document.js');
  assert.ok(documentTime(5) > documentTime(1));
  assert.equal(documentTime(1000), 600_000);
});

test('a query blocked by a dialog preserves both edits and their step counts', () =>
  withEditorPage('0.24.6', async ({ page, source, value }) => {
    await value('photo.document.open', { assetId: source.id });
    const original = page.tabs[0]!;
    await value('photo.document.edit', invert);
    const first = page.tabs[0]!;
    page.box.onSwap = true;
    const query = { steps: [{ command: 'layer.list', params: {} }] };
    const edit = await value('photo.document.edit', { steps: [...query.steps, ...invert.steps] });
    assert.match(said(edit), /Do not run the steps again/);
    const second = page.tabs[0];
    assert.equal(pictured(await value('photo.document.edit', query)), true);
    page.box.onSwap = false;
    await value('photo.document.answer', { inputs: [{ key: 'Enter' }] });
    assert.deepEqual(await value('photo.document.edit', query), { note: 'The open document is unchanged.',
      output: [{ command: 'layer.list', text: JSON.stringify({ ran: 'layer.list' }) }] });
    assert.equal(page.tabs[0], second);
    assert.deepEqual(page.counts, [1, 2]);
    await value('photo.document.revert', {});
    assert.deepEqual(page.tabs[0], first);
    await value('photo.document.revert', {});
    assert.deepEqual(page.tabs[0], original);
  }));
