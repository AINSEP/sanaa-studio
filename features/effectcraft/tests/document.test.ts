import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { decode, encode, framedEditor } from '@sanaa/craft/testing/page';
import { createEditorDocument } from '../ui/document.js';

const base64 = (text: string) => Buffer.from(text).toString('base64');

/** EffectCraft with one project: its items, its history of states, its files and the download it offers on a save. */
function effectcraft() {
  const fx = { path: null as string | null, states: [{ id: 's0', items: [] as string[] }], current: 0, files: new Set<string>(), next: 1 };
  const items = () => fx.states[fx.current]!.items;
  const change = (item: string) => {
    fx.states.splice(fx.current + 1, Infinity, { id: 's' + fx.next++, items: [...items(), item] });
    fx.current += 1;
  };
  let download = (_name: string, _bytes: string) => {};
  const commands: Record<string, (params: Record<string, unknown>) => unknown> = {
    'project.summary': () => ({ path: fx.path, items: items(), time: Math.random() }),
    'edit.history.list': () => ({ current: fx.current, states: fx.states }),
    'edit.undo': () => { fx.current -= 1; return { steps: 1 }; },
    'layer.newText': ({ text }) => { change(String(text)); return { layer: 1 }; },
    'comp.info': () => { throw new Error('there is no composition'); },
    'file.saveAs': ({ path }) => { fx.path = String(path); download(fx.path, items().join('|')); },
  };
  /** What the next screenshots, or commands, fail with. */
  const faults: { refuses?: string; broken?: string } = {};
  const api = {
    execute: async (command: string, params: Record<string, unknown>) => {
      if (faults.broken) throw new Error(faults.broken);
      return commands[command]!(params);
    },
    addFile: async (file: File) => {
      if (!file.name.endsWith('.ecproj')) { fx.files.add(file.name); return change(file.name); }
      const loaded = (await file.text()).split('|');
      // As the engine does: the file is read after `addFile` has answered, and the new project has a state of its own.
      setTimeout(() => Object.assign(fx, { path: '/' + file.name, states: [{ id: 's' + fx.next++, items: loaded }], current: 0 }), 10);
    },
    renderFrame: async () => { throw new Error('there is no composition'); },
    screenshot: async () => {
      if (faults.refuses) throw new Error(faults.refuses);
      return { png: base64('window of ' + items().join('|')) };
    },
  };
  const page = framedEditor({ api: { effectcraft: api, effectcraftLoad: { readyMs: 5 } } });
  download = downloads(page.frame.contentWindow as unknown as Record<string, unknown>);
  return { fx, items, change, page, faults, editor: createEditorDocument(page.frame) };
}

/** The browser parts a download goes through. */
function downloads(view: Record<string, unknown>) {
  const blobs = new Map<string, Blob>();
  class Anchor { href = ''; download = ''; click() {} }
  view.URL = { createObjectURL: (blob: Blob) => { blobs.set('blob:' + blobs.size, blob); return 'blob:' + (blobs.size - 1); } };
  view.HTMLAnchorElement = Anchor;
  return (name: string, bytes: string) => {
    const urls = view.URL as { createObjectURL(blob: Blob): string };
    Object.assign(new Anchor(), { href: urls.createObjectURL(new Blob([bytes])), download: name.replace(/^\//, '') }).click();
  };
}
const media = (name: string) => ({ name, bytes: encode('media') });

test('footage is added once, a project opens, and a save takes the file it offers', async () => {
  const { fx, items, editor } = effectcraft();
  await editor.open(media('clip.mp4'));
  assert.deepEqual(items(), ['clip.mp4']);
  const saved = await editor.save();
  assert.deepEqual([saved.name, decode(saved.bytes)], ['Untitled.ecproj', 'clip.mp4']);
  await editor.open({ name: 'Intro.ecproj', bytes: encode('a|b') });
  assert.deepEqual([fx.path, items()], ['/Intro.ecproj', ['a', 'b']]);
  assert.equal((await editor.save()).name, 'Intro.ecproj');
});

test('a project named like the open one counts as open only once it has loaded', async () => {
  const { items, editor } = effectcraft();
  await editor.open({ name: 'Intro.ecproj', bytes: encode('a') });
  await editor.open({ name: 'Intro.ecproj', bytes: encode('b') });
  assert.deepEqual(items(), ['b']);
  // The saved mark is the new project's, so it does not read as unsaved work and another project opens.
  await editor.open({ name: 'Next.ecproj', bytes: encode('c') });
  assert.deepEqual(items(), ['c']);
});

test('footage provided for a project leaves the open project as it was', async () => {
  const { fx, items, editor } = effectcraft();
  await editor.open(media('still.png'));
  await editor.provide!(media('clip.mp4'));
  await editor.provide!({ name: 'Old.ecproj', bytes: encode('other') });
  assert.deepEqual([items(), fx.path, [...fx.files]], [['still.png'], null, ['still.png', 'clip.mp4']]);
});

test('commands change the open project and revert takes exactly them back', async () => {
  const { items, change, editor } = effectcraft();
  await editor.commands!.run([{ command: 'layer.newText', params: { text: 'a' } }]);
  const look = await editor.commands!.look();
  assert.equal(decode(look.picture!), 'window of a');
  await editor.commands!.revert();
  assert.deepEqual(items(), []);
  await editor.commands!.run([{ command: 'layer.newText', params: { text: 'a' } }]);
  change('by hand');
  await assert.rejects(editor.commands!.revert(), /changed after the last AI edit/);
});

test('with no composition and no frame to screenshot, a look still says what is open, and why there is no picture', async () => {
  const { faults, editor } = effectcraft();
  await editor.open(media('clip.mp4'));
  faults.refuses = 'no frame was presented (window hidden or display asleep)';
  const look = await editor.commands!.look();
  assert.deepEqual([look.picture, look.missing], [undefined, faults.refuses]);
  assert.deepEqual((JSON.parse(look.text) as { project: { items: string[] }; composition: unknown }).project.items, ['clip.mp4']);
  faults.broken = 'the project cannot be read';
  await assert.rejects(editor.commands!.look(), /cannot be read/);
});

test('a click that changes nothing is not a change, and one that changes something is', async () => {
  const { change, page, editor } = effectcraft();
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save') });
  await wait(50);
  page.touch('pointerup');
  await wait(1_200);
  assert.deepEqual(heard, []);
  change('by hand');
  page.touch('pointerup');
  await wait(1_200);
  assert.deepEqual(heard, ['changed']);
});

test('it turns light or dark with Studio by EffectCraft\'s own Appearance Mode preference', async () => {
  const sent: unknown[] = [];
  const editor = createEditorDocument(framedEditor({ api: { effectcraft: { execute: async (command: string, params: object) => { sent.push([command, params]); } }, effectcraftLoad: { readyMs: 5 } } }).frame);
  await editor.theme!('light');
  await editor.theme!('dark');
  assert.deepEqual(sent, [['prefs.set', { key: 'appearance.appearanceMode', value: 'light' }], ['prefs.set', { key: 'appearance.appearanceMode', value: 'dark' }]]);
});
