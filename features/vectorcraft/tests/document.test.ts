import assert from 'node:assert/strict';
import test from 'node:test';
import type { EditorDocument } from '@sanaa/contracts';
import { decode, encode, framedEditor } from '@sanaa/craft/testing/page';
import { createEditorDocument } from '../ui/document.js';

const base64 = (text: string) => Buffer.from(text).toString('base64');
type Tab = { uid: number; title: string; shapes: string[]; path?: string };

/** VectorCraft with its tabs, whose shapes are their content. It starts on its Welcome screen, without one. */
function vectorcraft() {
  const tabs: Tab[] = [];
  const state = { front: 0, next: 1 };
  const tab = () => {
    const open = tabs[state.front];
    if (!open) throw new Error('command is not available right now: no document open');
    return open;
  };
  const add = (title: string, shapes: string[]) => { tabs.push({ uid: state.next++, title, shapes }); state.front = tabs.length - 1; };
  const written = (format: string) => ({
    name: tab().title.replace(/\.[^.]+$/, '') + '.' + format, dataBase64: base64(format + ':' + tab().shapes.join('|')),
  });
  const commands: Record<string, (params: Record<string, unknown>) => unknown> = {
    'document.inspect': () => ({ uid: tab().uid, path: tab().path ?? null, fileInfoTitle: tab().title, history: tab().shapes, paint: 'not described' }),
    'document.export': ({ format }) => format === 'png' ? { dataBase64: base64('picture of ' + tab().shapes.join('|')) } : written(String(format)),
    // In the browser build, Save fails for a document the owner has saved: it writes to that file's path.
    'document.save': ({ format }) => { if (tab().path) throw new Error('no file system here'); return written(String(format)); },
    'shape.rectangle': ({ name }) => { tab().shapes.push(String(name)); return { id: tab().shapes.length }; },
    'edit.undo': () => { if (tab().shapes.length < 2) throw new Error('nothing to undo'); tab().shapes.pop(); return null; },
    'file.nextDocument': () => { state.front = (state.front + 1) % tabs.length; return null; },
  };
  const page = framedEditor({
    api: { vectorcraft: {
      execute: async (command: string, params: Record<string, unknown>) => {
        const run = commands[command];
        if (!run) throw new Error('unknown command `' + command + '`');
        return run(params);
      },
      uiInspect: async () => ({ activeDocument: state.front, documents: tabs.map(({ title }) => ({ title })) }),
    } },
    opened: ({ type, name, bytes }) => {
      assert.equal(type, 'vectorcraft:open');
      const [first = '', ...rest] = decode(new Uint8Array(bytes)).split('|');
      // A project shows the title stored in it, not the name it was posted under.
      if (first.startsWith('title=')) add(first.slice(6), rest);
      else add(name, [first, ...rest]);
    },
  });
  const editor = createEditorDocument(page.frame);
  page.post({ type: 'vectorcraft:ready' });
  return { tabs, state, page, editor, tab };
}
const logo = (): EditorDocument => ({ name: 'Logo.svg', bytes: encode('dot') });
const step = (name: string) => ({ command: 'shape.rectangle', params: { name } });

test('a posted file opens in front and is saved under its own name and format', async () => {
  const { tab, editor } = vectorcraft();
  await assert.rejects(editor.save(), /No document is open in VectorCraft/);
  await assert.rejects(editor.commands!.look(), /No document is open in VectorCraft/);
  await editor.open(logo());
  let saved = await editor.save();
  assert.deepEqual([saved.name, decode(saved.bytes)], ['Logo.svg', 'svg:dot']);
  await editor.open({ name: 'Photo.png', bytes: encode('pixels') });
  saved = await editor.save();
  assert.deepEqual([saved.name, decode(saved.bytes)], ['Photo.vectorcraft', 'vectorcraft:pixels']);
  // The owner saved it in VectorCraft.
  tab().path = 'Photo.pdf';
  assert.equal((await editor.save()).name, 'Photo.pdf');
});

test('a project is saved as a project under its file name, whatever title it keeps inside', async () => {
  const { editor } = vectorcraft();
  await editor.open({ name: 'My logo.vectorcraft', bytes: encode('title=shape.svg|dot') });
  const saved = await editor.save();
  assert.deepEqual([saved.name, decode(saved.bytes)], ['My logo.vectorcraft', 'vectorcraft:dot']);
});

test('a file VectorCraft does not show is reported', async () => {
  const { page, editor } = vectorcraft();
  Object.assign(page.frame.contentWindow!, { postMessage: () => undefined });
  await assert.rejects(editor.open(logo()), /did not open the file/);
});

test('commands change the front artwork, and revert takes back exactly the last run', async () => {
  const { tab, editor } = vectorcraft();
  await editor.open(logo());
  assert.deepEqual(await editor.commands!.run([step('a'), step('b')]), ['{"id":2}', '{"id":3}']);
  const look = await editor.commands!.look();
  assert.equal(decode(look.picture!), 'picture of dot|a|b');
  assert.deepEqual(Object.keys(JSON.parse(look.text)), ['fileInfoTitle', 'history']);
  await editor.commands!.revert();
  assert.deepEqual(tab().shapes, ['dot']);
  await assert.rejects(editor.commands!.revert(), /no AI edit/);
});

test('revert leaves the artwork alone once the owner has changed it', async () => {
  const { tab, editor } = vectorcraft();
  await editor.open(logo());
  await editor.commands!.run([step('a')]);
  tab().shapes.push('by hand');
  await assert.rejects(editor.commands!.revert(), /changed after the last AI edit/);
  assert.deepEqual(tab().shapes, ['dot', 'a', 'by hand']);
});

test('revert never undoes in another tab than the one the edit started on', async () => {
  const { tabs, editor } = vectorcraft();
  await editor.open(logo());
  await editor.commands!.run([step('mine')]);
  await editor.open({ name: 'Other.svg', bytes: encode('dot') });
  await editor.commands!.run([step('a'), { command: 'file.nextDocument', params: {} }]);
  await assert.rejects(editor.commands!.revert(), /another document/);
  assert.deepEqual(tabs.map(tab => tab.shapes), [['dot', 'mine'], ['dot', 'a']]);
});

test('a first Save under a new extension is a save; an export and a copy are handed over', async () => {
  const { page, tab, editor } = vectorcraft();
  await editor.open(logo());
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save'), exported: file => heard.push(file.name) });
  // VectorCraft marks a Save and an export the same way.
  const file = (name: string) => ({ type: 'vectorcraft:save', name, saveAs: false, export: false, bytes: encode('x').buffer });
  page.post(file('Logo.png'));
  page.post(file('Logo copy.vectorcraft'));
  tab().path = 'Logo.vectorcraft';
  page.post(file('Logo.vectorcraft'));
  await new Promise(done => setTimeout(done, 10));
  assert.deepEqual(heard, ['Logo.png', 'Logo copy.vectorcraft', 'save']);
});

test('a hand edit is noticed from the artwork itself, after the owner\'s own input', async () => {
  const { page, tab, editor } = vectorcraft();
  await editor.open(logo());
  const heard: string[] = [];
  const stop = editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => undefined });
  const settle = () => new Promise(done => setTimeout(done, 1_100));
  page.touch('pointerup');
  await settle();
  assert.deepEqual(heard, []);
  tab().shapes.push('by hand');
  page.touch('pointerup');
  await settle();
  assert.deepEqual(heard, ['changed']);
  stop();
});

test('it turns light or dark with Studio by VectorCraft\'s own brightness command', async () => {
  const sent: unknown[] = [];
  const editor = createEditorDocument(framedEditor({ api: { vectorcraft: { execute: async (command: string, params: object) => { sent.push([command, params]); } } } }).frame);
  await editor.theme!('light');
  await editor.theme!('dark');
  assert.deepEqual(sent, [['window.brightness', { brightness: 'light' }], ['window.brightness', { brightness: 'mediumDark' }]]);
});
