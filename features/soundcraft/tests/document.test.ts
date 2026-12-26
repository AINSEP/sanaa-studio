import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, encode, framedEditor } from '@sanaa/craft/testing/page';
import { createEditorDocument } from '../ui/document.js';

const base64 = (text: string) => Buffer.from(text).toString('base64');
type Dropped = { name: string };

/** SoundCraft with one session: its tracks, its undo stack and the download behind Save As. */
function soundcraft() {
  const studio = { name: 'Untitled', path: null as string | null, tracks: [] as string[], sources: [] as { id: number; name: string; loaded: boolean }[], undo: [] as string[], zoom: 1, dialog: null as string | null };
  let download = (_name: string, _bytes: string) => {};
  const commands: Record<string, (params: Record<string, unknown>) => unknown> = {
    'engine.history': () => ({ undo: [...studio.undo] }),
    'edit.undo': () => { studio.undo.pop(); studio.tracks.pop(); return null; },
    'track.new': ({ name }) => { studio.tracks.push(String(name)); studio.undo.push('New...'); return null; },
    'session.save_as': ({ path }) => {
      studio.path = String(path) + 'z';
      studio.name = String(path).replace('.scraft', '');
      download(studio.path, studio.tracks.join('|'));
    },
  };
  const dropped = ({ name }: Dropped) => {
    if (studio.dialog) return;
    if (name.endsWith('.scraftz')) return void Object.assign(studio, { name: name.slice(0, -8), path: name, tracks: ['from ' + name], sources: [], undo: [] });
    studio.sources.push({ id: studio.sources.length + 1, name, loaded: false });
    studio.tracks.push(name);
    studio.undo.push('Import Audio');
  };
  const api = {
    execute: async (command: string, params: Record<string, unknown>) => commands[command]!(params),
    docInspect: async () => structuredClone({ name: studio.name, path: studio.path, tracks: studio.tracks, sources: studio.sources, zoom: studio.zoom }),
    uiInspect: async () => ({ dialog: studio.dialog }),
    screenshot: async () => ({ data: base64('window of ' + studio.tracks.join('|')) }),
  };
  const page = framedEditor({ api: { soundcraft: api } });
  const view = page.frame.contentWindow as unknown as Record<string, unknown>;
  const canvas = { dispatchEvent: (event: { type: string; dataTransfer: { dropped: Dropped[] } }) => { if (event.type === 'drop') dropped(event.dataTransfer.dropped[0]!); } };
  view.document = { getElementById: () => null, querySelector: () => canvas };
  view.DataTransfer = class { dropped: Dropped[] = []; items = { add: (file: Dropped) => { this.dropped.push(file); } }; };
  view.DragEvent = class { constructor(readonly type: string, init: object) { Object.assign(this, init); } };
  download = downloads(view);
  return { studio, editor: createEditorDocument(page.frame) };
}

/** The browser parts a download goes through. */
function downloads(view: Record<string, unknown>) {
  const blobs = new Map<string, Blob>();
  class Anchor { href = ''; download = ''; click() {} }
  view.URL = { createObjectURL: (blob: Blob) => { blobs.set('blob:' + blobs.size, blob); return 'blob:' + (blobs.size - 1); } };
  view.HTMLAnchorElement = Anchor;
  return (name: string, bytes: string) => {
    const urls = view.URL as { createObjectURL(blob: Blob): string };
    Object.assign(new Anchor(), { href: urls.createObjectURL(new Blob([bytes])), download: name }).click();
  };
}
const file = (name: string) => ({ name, bytes: encode('audio') });

test('the first sound names the bundled session and adding another sound keeps that name', async () => {
  const { studio, editor } = soundcraft();
  await editor.open(file('tone.wav'));
  await editor.open(file('voice.mp3'));
  assert.deepEqual(studio.sources.map(({ name }) => name), ['tone.wav', 'voice.mp3']);
  for (const source of studio.sources) source.loaded = true;
  const saved = await editor.save();
  assert.deepEqual([saved.name, decode(saved.bytes)], ['tone.scraftz', 'tone.wav|voice.mp3']);
  assert.equal((await editor.save()).name, 'tone.scraftz');
});

test('a name set in SoundCraft takes precedence over the first sound', async () => {
  const { studio, editor } = soundcraft();
  await editor.open(file('tone.wav'));
  studio.name = 'Arrangement';
  assert.equal((await editor.save()).name, 'Arrangement.scraftz');
});

test('adding sound to an existing session preserves its filename', async () => {
  const { editor } = soundcraft();
  await editor.open(file('Untitled.scraftz'));
  await editor.open(file('tone.wav'));
  assert.equal((await editor.save()).name, 'Untitled.scraftz');
});

test('a new blank session can take the name of its own first sound', async () => {
  const { studio, editor } = soundcraft();
  await editor.open(file('tone.wav'));
  studio.sources = [];
  studio.tracks = [];
  await editor.open(file('room.take.wav'));
  assert.equal((await editor.save()).name, 'room.take.scraftz');
});

test('a session opens in place of the one before', async () => {
  const { studio, editor } = soundcraft();
  await editor.open(file('Two.scraftz'));
  assert.deepEqual([studio.name, studio.tracks], ['Two', ['from Two.scraftz']]);
});

test('a question SoundCraft asks before it drops unsaved work is left to the owner', async () => {
  const { studio, editor } = soundcraft();
  studio.dialog = 'save_changes';
  await assert.rejects(editor.open(file('Two.scraftz')), /asking a question/);
  assert.equal(studio.name, 'Untitled');
});

test('revert takes back the last edit although the view changed since, and keeps a track renamed by hand', async () => {
  const { studio, editor } = soundcraft();
  const add = (name: string) => [{ command: 'track.new', params: { name } }];
  await editor.commands!.run(add('a'));
  studio.zoom = 4;
  assert.equal(decode((await editor.commands!.look()).picture!), 'window of a');
  await editor.commands!.revert();
  assert.equal(studio.tracks.length, 0);
  await editor.commands!.run(add('a'));
  studio.tracks.splice(0, 1, 'renamed');
  await assert.rejects(editor.commands!.revert(), /changed after the last AI edit/);
});

test('sound that joins the session is a change, although SoundCraft does not report one', async () => {
  const { editor } = soundcraft();
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => undefined });
  await editor.open({ name: 'tone.wav', bytes: encode('sound') });
  assert.deepEqual(heard, ['changed']);
});

test('it turns light or dark with Studio by SoundCraft\'s own theme command', async () => {
  const sent: unknown[] = [];
  const editor = createEditorDocument(framedEditor({ api: { soundcraft: { execute: async (command: string, params: object) => { sent.push([command, params]); } } } }).frame);
  await editor.theme!('light');
  await editor.theme!('dark');
  assert.deepEqual(sent, [['ui.theme', { mode: 'light' }], ['ui.theme', { mode: 'dark' }]]);
});
