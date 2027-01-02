import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, encode, framedEditor } from '@sanaa/craft/testing/page';
import { createEditorDocument } from '../ui/document.js';

const base64 = (text: string) => Buffer.from(text).toString('base64');

/** FilmCraft with one project: its items, an undo stack and the files it was ever given. */
function filmcraft() {
  const film = { name: 'Untitled', path: null as string | null, items: [] as string[], undo: [] as string[], files: new Set<string>(), playhead: 0, missing: [] as string[] };
  const change = (label: string, item: string) => { film.items.push(item); film.undo.push(label); page.post({ type: 'filmcraft:dirty', dirty: true }); };
  const write = (saveAs: boolean) => {
    const bytes = encode(film.items.join('|')).buffer;
    page.post({ type: 'filmcraft:save', name: film.path!.split('/').pop(), saveAs, bytes });
  };
  const commands: Record<string, (params: Record<string, unknown>) => unknown> = {
    'project.inspect': () => ({ name: film.name, path: film.path, root: film.items }),
    'sequence.inspect': () => ({ playhead: film.playhead, selection: [], tracks: film.items }),
    'history.list': () => ({ undo: [...film.undo], redo: [] }),
    'edit.undo': () => { film.undo.pop(); film.items.pop(); return null; },
    'graphics.newText': ({ text }) => { change('New Graphic', String(text)); return { clip: film.items.length }; },
    'file.save': () => write(false),
    'file.saveAs': ({ path }) => { film.path = String(path); write(true); },
  };
  const page = framedEditor({
    api: { filmcraft: {
      execute: async (command: string, params: Record<string, unknown>) => commands[command]!(params),
      screenshot: async () => ({ data: base64('picture of ' + film.items.join('|')) }),
    } },
    opened: ({ name, bytes }) => {
      if (!name.endsWith('.fcproj')) { film.files.add(name); return change('Import ' + name, name); }
      const items = decode(new Uint8Array(bytes)).split('|');
      Object.assign(film, { name: name.slice(0, -7), path: '/projects/' + name, items, undo: [], missing: items.filter(item => item.endsWith('.mp4') && !film.files.has(item)) });
    },
  });
  const editor = createEditorDocument(page.frame);
  page.post({ type: 'filmcraft:ready' });
  return { film, page, editor };
}
const media = (name: string) => ({ name, bytes: encode('media') });
const trip = { name: 'Trip.fcproj', bytes: encode('clip.mp4|title') };

test('footage is imported into the open project, and the first save names it', async () => {
  const { film, editor } = filmcraft();
  await editor.open(media('clip.mp4'));
  await editor.open(media('still.png'));
  assert.deepEqual(film.items, ['clip.mp4', 'still.png']);
  const saved = await editor.save();
  assert.equal(saved.name, 'Untitled.fcproj');
  assert.equal(decode(saved.bytes), 'clip.mp4|still.png');
  assert.equal((await editor.save()).name, 'Untitled.fcproj');
});

test('footage provided for a project is there for it, and leaves the project before it as it was', async () => {
  const { film, editor } = filmcraft();
  await editor.open(media('still.png'));
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save') });
  await editor.provide!(media('clip.mp4'));
  assert.deepEqual([film.items, film.undo], [['still.png'], ['Import still.png']]);
  assert.deepEqual(heard, []);
  await editor.open(trip);
  assert.deepEqual([film.path, film.missing], ['/projects/Trip.fcproj', []]);
});

test('an earlier version of a project among its sources is not opened', async () => {
  const { film, editor } = filmcraft();
  await editor.open(trip);
  await editor.provide!({ name: 'Old.fcproj', bytes: encode('other') });
  assert.equal(film.path, '/projects/Trip.fcproj');
});

test('revert takes back the last edit although the playhead moved since', async () => {
  const { film, editor } = filmcraft();
  await editor.open(trip);
  await editor.commands!.run([{ command: 'graphics.newText', params: { text: 'a' } }]);
  film.playhead = 5;
  const look = await editor.commands!.look();
  assert.equal(decode(look.picture!), 'picture of clip.mp4|title|a');
  await editor.commands!.revert();
  assert.deepEqual(film.items, ['clip.mp4', 'title']);
});

test('a file FilmCraft does not take is reported', async () => {
  const page = framedEditor({ api: { filmcraft: { execute: async () => ({ undo: [] }) } } });
  const editor = createEditorDocument(page.frame);
  page.post({ type: 'filmcraft:ready' });
  await assert.rejects(editor.open(media('odd.mov')), /did not open odd\.mov/);
});

test('opening a project does not replace one with unsaved changes', async () => {
  const { film, editor } = filmcraft();
  editor.watch!({ changed: () => undefined, saveRequested: () => undefined });
  await editor.open(trip);
  await editor.commands!.run([{ command: 'graphics.newText', params: { text: 'by the AI' } }]);
  await assert.rejects(editor.open({ name: 'Other.fcproj', bytes: encode('other') }), /changes that are not saved.*Other\.fcproj/);
  assert.equal(film.path, '/projects/Trip.fcproj');
  await editor.save();
  editor.filed!();
  await editor.open({ name: 'Other.fcproj', bytes: encode('other') });
  assert.equal(film.path, '/projects/Other.fcproj');
});

test('it turns light or dark with Studio by FilmCraft\'s own Appearance Mode preference', async () => {
  const sent: unknown[] = [];
  const editor = createEditorDocument(framedEditor({ api: { filmcraft: { execute: async (command: string, params: object) => { sent.push([command, params]); } } } }).frame);
  await editor.theme!('light');
  await editor.theme!('dark');
  assert.deepEqual(sent, [['prefs.set', { key: 'appearance.appearanceMode', value: 'light' }], ['prefs.set', { key: 'appearance.appearanceMode', value: 'dark' }]]);
  sent.length = 0;
  await editor.theme!('light', '#378ef0');
  assert.deepEqual(sent, [['prefs.set', { key: 'appearance.appearanceMode', value: 'light' }], ['prefs.set', { key: 'appearance.highlightColor', value: '#378ef0' }]]);
  // An amber too light for FilmCraft's white button text is darkened.
  sent.length = 0;
  await editor.theme!('light', '#f5b540');
  const [, [, { value }]] = sent as [unknown, [string, { value: string }]];
  assert.match(value, /^#[0-9a-f]{6}$/);
  assert.ok(Number.parseInt(value.slice(1, 3), 16) < 0xc0, value);
});
