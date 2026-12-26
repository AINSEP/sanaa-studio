import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { documentDigest, type ModuleServices } from '@sanaa/contracts';
import { decode, encode, keyedEditor } from '@sanaa/craft/testing/keyed';
import { designEditorActions, type DesignEngine } from '../src/editor-actions.js';
import { createEditorDocument } from '../ui/document.js';

/** DesignCraft with open documents, the last one in front. */
function designcraft() {
  const tabs: { name: string; text: string }[] = [];
  const keys: string[] = [];
  const front = () => tabs.at(-1);
  const page = keyedEditor({
    pressed(combo) {
      keys.push(combo);
      if (combo === 'C+o') page.pick();
      if (combo === 'C+s' && front()) page.download(front()!.name, encode(front()!.text));
      if (combo === 'C+w') tabs.pop();
    },
    opened: ({ name, bytes }) => { tabs.push({ name, text: decode(bytes) }); },
  });
  return { page, tabs, keys, editor: createEditorDocument(page.frame) };
}

test('a file is opened through DesignCraft\'s own dialog and saved by taking its download', async () => {
  const { page, editor } = designcraft();
  await editor.open({ name: 'Mag.designcraft', bytes: encode('one') });
  const saved = await editor.save();
  assert.equal(saved.name, 'Mag.designcraft');
  assert.equal(decode(saved.bytes), 'one');
  assert.deepEqual(page.downloaded, []);
});

test('a swap saves, closes the front document and opens the new one, and answers no dialog', async () => {
  const { keys, tabs, editor } = designcraft();
  await editor.open({ name: 'Mag.designcraft', bytes: encode('one') });
  keys.length = 0;
  const next = { name: 'Mag.designcraft', bytes: encode('two') };
  const result = await editor.replace({ expected: await documentDigest(encode('one')), next });
  assert.equal(result.replaced, true);
  assert.deepEqual(keys, ['C+s', 'C+w', 'C+o', 'C+s']);
  assert.deepEqual(tabs.map(tab => tab.text), ['two']);
});

test('the owner\'s input counts as a change once Studio has opened a document', async () => {
  const { page, editor } = designcraft();
  let changes = 0;
  const stop = editor.watch!({ changed: () => { changes += 1; }, saveRequested: () => undefined });
  page.touch('pointerup');
  assert.equal(changes, 0);
  await editor.open({ name: 'Mag.designcraft', bytes: encode('one') });
  page.touch('pointerup');
  page.touch('keyup');
  assert.equal(changes, 2);
  stop();
  page.touch('pointerup');
  assert.equal(changes, 2);
});

/** A DesignCraft engine that appends each command to the document and pictures what it holds. */
function engine() {
  const runs: { format: string; steps: number }[] = [];
  return { runs, engine: {
    async inspect() { return { assetId: '', text: '{"pages":1}' }; },
    async edit({ directory, sources, plan }: Parameters<DesignEngine['edit']>[0]) {
      runs.push({ format: plan.format, steps: plan.steps.length });
      const path = join(directory, 'result.' + plan.format);
      const text = String(await readFile(sources[0]!.path));
      await writeFile(path, [text, ...plan.steps.map(step => step.command)].join('+'));
      return { files: [{ path, key: 'result', extension: plan.format }] };
    },
  } as unknown as DesignEngine };
}
const context = () => ({
  signal: new AbortController().signal,
  files: { read: (path: string) => readFile(path), write: (path: string, bytes: Uint8Array) => writeFile(path, bytes) },
  services: { staging: async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sanaa-design-'));
    return { directory, dispose: () => rm(directory, { recursive: true, force: true }) };
  } } as unknown as ModuleServices,
});

test('an edit runs the commands on a copy and pictures page 1 of the result', async () => {
  const fake = engine();
  const actions = designEditorActions(fake.engine);
  const result = await actions.edit({ bytes: encode('doc'), steps: [{ command: 'frame.create', params: {} }] }, context());
  assert.equal(decode(result.bytes), 'doc+frame.create');
  assert.equal(decode(result.picture), 'doc+frame.create');
  assert.match(result.text, /page 1.*"pages":1/);
  assert.deepEqual(fake.runs, [{ format: 'designcraft', steps: 1 }, { format: 'png', steps: 0 }]);
});

test('a command with a file path is refused before the engine runs', async () => {
  const fake = engine();
  const steps = [{ command: 'file.place', params: { path: '/etc/passwd' } }];
  await assert.rejects(designEditorActions(fake.engine).edit({ bytes: encode('doc'), steps }, context()));
  assert.deepEqual(fake.runs, []);
});

test('the owner is listened to only once DesignCraft reports loaded', async () => {
  const { page, editor } = designcraft();
  page.elements.set('designcraft_loading', {});
  let changes = 0;
  editor.watch!({ changed: () => { changes += 1; }, saveRequested: () => undefined });
  const loading = editor.loaded!();
  page.touch('pointerup');
  assert.equal(changes, 0);
  page.elements.delete('designcraft_loading');
  assert.equal(await loading, true);
  page.touch('pointerup');
  assert.equal(changes, 1);
});

test('the owner is not listened to when DesignCraft failed to load', async () => {
  const { page, editor } = designcraft();
  page.view.document.getElementById = () => { throw new Error('DesignCraft has stopped.'); };
  let changes = 0;
  editor.watch!({ changed: () => { changes += 1; }, saveRequested: () => undefined });
  assert.equal(await editor.loaded!(), false);
  page.touch('pointerup');
  assert.equal(changes, 0);
});

test('a save with nothing open says that may be why, and names the tools that open or make a layout', async () => {
  const { keys, editor } = designcraft();
  // The page cannot tell an empty editor from a dialog in front, so the refusal covers both.
  await assert.rejects(editor.save(), /nothing is open in the editor \(design\.create .*design\.document\.open.*or a dialog is open/s);
  assert.deepEqual(keys, ['C+s']);
});
