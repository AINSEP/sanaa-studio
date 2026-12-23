import assert from 'node:assert/strict';
import test from 'node:test';
import type { EditorDocument } from '@sanaa/contracts';
import { decode, encode, framedEditor } from '@sanaa/craft/testing/page';
import { createEditorDocument } from '../ui/document.js';

const base64 = (text: string) => Buffer.from(text).toString('base64');
type Tab = { id: number; name: string; layers: string[] };
type Params = { name: string; format: string; scope: string };

/** FigCraft with its tabs, whose layers are their content. It starts on its home screen, without one. */
function figcraft() {
  const tabs: Tab[] = [];
  const state = { front: -1, next: 5, notices: [] as { text: string }[], undone: [] as string[] };
  const tab = () => {
    const open = tabs[state.front];
    if (!open) throw new Error('no open document');
    return open;
  };
  const add = (name: string, layers: string[]) => { tabs.push({ id: state.next++, name, layers }); state.front = tabs.length - 1; };
  const commands: Record<string, (params: Params) => unknown> = {
    'file.saveAs': () => ({ data: base64(tab().layers.join('|')), name: tab().name + '.figcraft' }),
    'file.export': () => {
      if (!tab().layers.length) throw new Error('nothing to export');
      return { data: base64('picture of ' + tab().layers.join('|')) };
    },
    'node.create': ({ name }) => { tab().layers.push(name); return { id: tab().layers.length }; },
    'edit.undo': ({ scope }) => { state.undone.push(scope); tab().layers.pop(); return { undone: true }; },
  };
  const page = framedEditor({
    api: { figcraft: {
      execute: async (command: string, params: Params) => {
        const run = commands[command];
        if (!run) throw new Error('unknown command `' + command + '`');
        return run(params);
      },
      docInspect: async () => tabs[state.front] ? { id: tab().id, name: tab().name, pages: tab().layers } : { documents: 0 },
      uiInspect: async () => ({ notices: { items: state.notices } }),
      screenshot: async () => ({ data: base64('screen') }),
    } },
    opened: ({ type, name, bytes }) => {
      assert.equal(type, 'figcraft:open');
      const [title = '', ...layers] = decode(new Uint8Array(bytes)).split('|');
      if (title === 'broken') state.notices.push({ text: 'not a valid FigCraft file' });
      else add(title || name.replace(/\.[^.]+$/, ''), layers);
    },
  });
  const editor = createEditorDocument(page.frame);
  page.post({ type: 'figcraft:ready' });
  return { tabs, state, page, editor, tab };
}
/** A file whose document is titled `title`, or after the file name when that is empty. */
const file = (name: string, content: string): EditorDocument => ({ name, bytes: encode(content) });
const mock = () => file('Two.figcraft', 'Mock|box');
const step = (name: string) => ({ command: 'node.create', params: { name } });
const settle = () => new Promise(done => setTimeout(done, 1_100));

test('a posted file is saved as a .figcraft under its own name, not the title inside it', async () => {
  const { tab, editor } = figcraft();
  await assert.rejects(editor.save(), /No document is open in FigCraft/);
  await editor.open(mock());
  let saved = await editor.save();
  assert.deepEqual([saved.name, decode(saved.bytes)], ['Two.figcraft', 'box']);
  await editor.open(file('Logo.svg', '|path'));
  assert.equal((await editor.save()).name, 'Logo.figcraft');
  // The owner saved it under another name in FigCraft.
  tab().name = 'Renamed';
  assert.equal((await editor.save()).name, 'Renamed.figcraft');
});

test('FigCraft\'s own reason is given for a file it does not open', async () => {
  const { editor } = figcraft();
  await assert.rejects(editor.open(file('bad.figcraft', 'broken')), /could not open the file: not a valid FigCraft file/);
});

test('commands change the front design, and revert undoes exactly the last run on whichever page', async () => {
  const { tab, state, editor } = figcraft();
  await editor.open(mock());
  assert.deepEqual(await editor.commands!.run([step('a'), step('b')]), ['{"id":2}', '{"id":3}']);
  assert.equal(decode((await editor.commands!.look()).picture!), 'picture of box|a|b');
  await editor.commands!.revert();
  assert.deepEqual([tab().layers, state.undone], [['box'], ['file', 'file']]);
});

test('an empty page is pictured from the screen', async () => {
  const { editor } = figcraft();
  await editor.open(file('Blank.figcraft', 'Blank'));
  assert.equal(decode((await editor.commands!.look()).picture!), 'screen');
});

test('a hand edit is unsaved work; looking at another tab is not', async () => {
  const { page, state, tab, editor } = figcraft();
  await editor.open(mock());
  await editor.open(file('Other.figcraft', 'Other|circle'));
  const heard: string[] = [];
  const stop = editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save'), exported: out => heard.push(out.name) });
  state.front = 0;
  page.touch('pointerup');
  await settle();
  assert.deepEqual(heard, []);
  tab().layers.push('by hand');
  page.touch('pointerup');
  await settle();
  assert.deepEqual(heard, ['changed']);
  stop();
});

test('the owner\'s Save asks Studio to save and an export is handed over', () => {
  const { page, editor } = figcraft();
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save'), exported: out => heard.push(out.name) });
  const save = (name: string, saveAs: boolean) => page.post({ type: 'figcraft:save', name, saveAs, bytes: encode('x').buffer });
  save('shape.figcraft', true);
  save('Mock.png', false);
  save('Mock.fig', false);
  assert.deepEqual(heard, ['save', 'Mock.png', 'Mock.fig']);
});

test('it turns light or dark with Studio by FigCraft\'s own theme commands', async () => {
  const sent: unknown[] = [];
  const editor = createEditorDocument(framedEditor({ api: { figcraft: { execute: async (command: string, params: object) => { sent.push([command, params]); } } } }).frame);
  await editor.theme!('light');
  await editor.theme!('dark');
  assert.deepEqual(sent, [['view.themeLight', {}], ['view.themeDark', {}]]);
});
