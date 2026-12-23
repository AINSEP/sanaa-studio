import assert from 'node:assert/strict';
import test from 'node:test';
import type { EditorDocument } from '@sanaa/contracts';
import { decode, encode, framedEditor } from '@sanaa/craft/testing/page';
import { createEditorDocument } from '../ui/document.js';

type Develop = { exposure: number; curve: number[] };
type Params = {
  id?: number; active: number; value: number; point: number; settings: Develop; label: string; path: string; format: string; ids: number[];
};
type Photo = { id: number; file_name: string; content_hash: string; rating: number; develop: Develop };
const original = (): Develop => ({ exposure: 0, curve: [] });

/** LightCraft with a demo photo of its own, one Undo for its whole library, and an import that takes a moment. */
function lightcraft() {
  const photos: Photo[] = [{ id: 1, file_name: 'Demo.jpg', content_hash: 'demo', rating: 0, develop: original() }];
  const journal: { command: string; params: { paths?: string[] } }[] = [];
  const state = { active: 1, merged: [] as string[] };
  const photo = (id = state.active) => photos.find(candidate => candidate.id === id)!;
  const commands: Record<string, (params: Params) => unknown> = {
    'journal.list': () => journal,
    'catalog.query': () => ({ photos: photos.map(({ id }) => ({ id, deleted: false })) }),
    'photo.inspect': ({ id }) => structuredClone(photo(id)),
    'library.select': ({ active }) => { state.active = active; return null; },
    'develop.set': ({ value }) => { photo().develop.exposure = value; return null; },
    'develop.curve': ({ point }) => { photo().develop.curve.push(point); return null; },
    'develop.auto': () => { setTimeout(() => { photo().develop.exposure = 9; }, 5); return { pending: true }; },
    'develop.merge': ({ settings, label }) => { state.merged.push(label); photo().develop = structuredClone(settings); return null; },
    'app.export': ({ path, format, ids }) => {
      const { develop } = photo(ids[0]);
      page.post({ type: 'lightcraft:save', name: path, bytes: encode(format + ':' + JSON.stringify(develop)).buffer });
      return { files: [] };
    },
  };
  const page = framedEditor({
    api: { lightcraft: { command: async (id: string, params: string) => {
      const run = commands[id];
      if (!run) throw 'unknown command `' + id + '`';
      return JSON.stringify(run(JSON.parse(params) as Params));
    } } },
    opened: ({ type, name, bytes }) => {
      assert.equal(type, 'lightcraft:open');
      const hash = decode(new Uint8Array(bytes));
      journal.push({ command: 'library.import', params: { paths: ['web/' + hash + '/' + name] } });
      // The same picture is not imported twice, and nothing LightCraft cannot read is imported.
      if (hash !== 'broken' && !photos.some(known => known.content_hash === hash)) {
        photos.push({ id: photos.length + 1, file_name: name, content_hash: hash, rating: 0, develop: original() });
        state.active = photos.length;
      }
    },
  });
  const editor = createEditorDocument(page.frame);
  page.post({ type: 'lightcraft:ready' });
  return { photos, state, page, editor, photo };
}
const still = (name = 'Still.png', hash = 'abc'): EditorDocument => ({ name, bytes: encode(hash) });
const expose = (value: number) => ({ command: 'develop.set', params: { value } });
const settle = () => new Promise(done => setTimeout(done, 1_100));

test('a posted picture is imported, selected and saved developed in its own format', async () => {
  const { state, editor } = lightcraft();
  await editor.open(still());
  assert.equal(state.active, 2);
  await editor.commands!.run([expose(1)]);
  let saved = await editor.save();
  assert.deepEqual([saved.name, decode(saved.bytes)], ['Still.png', 'png:{"exposure":1,"curve":[]}']);
  await editor.open(still('Shot.jpg', 'def'));
  saved = await editor.save();
  assert.deepEqual([saved.name, decode(saved.bytes).split(':')[0]], ['Shot.jpg', 'jpeg']);
});

test('a picture LightCraft already has is selected and keeps the name it was opened under', async () => {
  const { state, editor } = lightcraft();
  await editor.open(still());
  state.active = 1;
  await editor.open(still('Again.avif'));
  assert.equal(state.active, 2);
  assert.equal((await editor.save()).name, 'Again.png');
});

test('a file LightCraft cannot read is reported', async () => {
  const { editor } = lightcraft();
  await assert.rejects(editor.open(still('Logo.svg', 'broken')), /could not read this file/);
});

test('revert puts back every earlier setting of the photo and leaves other photos alone', async () => {
  const { state, editor, photo } = lightcraft();
  await editor.open(still());
  await editor.commands!.run([expose(1), { command: 'develop.curve', params: { point: 3 } }]);
  await editor.commands!.revert();
  assert.deepEqual(photo(2).develop, original());
  assert.deepEqual(state.merged, ['Undo AI edit']);
  await assert.rejects(editor.commands!.revert(), /no AI edit/);
});

test('revert leaves the photo alone after a hand edit, and when another photo is selected', async () => {
  const { state, editor, photo } = lightcraft();
  await editor.open(still());
  await editor.commands!.run([expose(1)]);
  photo().develop.curve.push(7);
  await assert.rejects(editor.commands!.revert(), /changed after the last AI edit/);
  await editor.commands!.run([expose(2)]);
  state.active = 1;
  await assert.rejects(editor.commands!.revert(), /changed after the last AI edit/);
  assert.deepEqual([photo(2).develop.exposure, state.merged], [2, []]);
});

test('a command that answers before it is done is waited for', async () => {
  const { editor, photo } = lightcraft();
  await editor.open(still());
  await editor.commands!.run([{ command: 'develop.auto', params: {} }]);
  assert.equal(photo().develop.exposure, 9);
  await editor.commands!.revert();
  assert.equal(photo().develop.exposure, 0);
});

test('only the owner\'s own edits count as unsaved: not browsing, and not LightCraft storing its library', async () => {
  const { page, state, editor, photo } = lightcraft();
  await editor.open(still());
  const heard: string[] = [];
  const stop = editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save'), exported: file => heard.push(file.name) });
  page.post({ type: 'lightcraft:dirty', dirty: true });
  page.touch('pointerup');
  await settle();
  state.active = 1;
  page.touch('pointerup');
  await settle();
  assert.deepEqual(heard, []);
  photo().develop.exposure = 2;
  page.touch('pointerup');
  await settle();
  assert.deepEqual(heard, ['changed']);
  stop();
});

test('an export from LightCraft\'s own dialog is handed over, not taken for a Save', () => {
  const { page, editor } = lightcraft();
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save'), exported: file => heard.push(file.name) });
  page.post({ type: 'lightcraft:save', name: 'Still.jpg', bytes: encode('x').buffer });
  assert.deepEqual(heard, ['Still.jpg']);
});

test('it turns light or dark with Studio by LightCraft\'s own Appearance Mode command', async () => {
  const sent: unknown[] = [];
  const editor = createEditorDocument(framedEditor({ api: { lightcraft: { command: async (command: string, params: string) => { sent.push([command, JSON.parse(params)]); return 'null'; } } } }).frame);
  await editor.theme!('light');
  await editor.theme!('dark');
  assert.deepEqual(sent, [['view.appearance', { mode: 'light' }], ['view.appearance', { mode: 'dark' }]]);
});
