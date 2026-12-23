import assert from 'node:assert/strict';
import test from 'node:test';
import type { EditorDocument } from '@sanaa/contracts';
import { decode, encode, framedEditor } from '@sanaa/craft/testing/page';
import { createEditorDocument } from '../ui/document.js';

const base64 = (text: string) => Buffer.from(text).toString('base64');

type Deck = { name: string; slides: string[]; saved: boolean };

/** DeckCraft with its presentations, whose slides are their content. `deck` is the one in front. */
function deckcraft() {
  const deck: Deck = { name: 'Presentation1.deckcraft', slides: ['title'], saved: false };
  const behind: Deck[] = [];
  const bringUp = (next: Deck) => { behind.push({ ...deck }); Object.assign(deck, next); };
  const commands: Record<string, (params: Record<string, unknown>) => unknown> = {
    'file.saveBytes': () => ({ data: base64(deck.slides.join('|')) }),
    'file.save': () => {
      deck.saved = true;
      page.post({ type: 'deckcraft:save', name: deck.name, saveAs: false, bytes: encode(deck.slides.join('|')).buffer });
    },
    'file.new': () => bringUp({ name: 'Presentation' + (behind.length + 2) + '.deckcraft', slides: ['title'], saved: false }),
    'window.next': () => { const next = behind.shift(); if (next) bringUp(next); },
    'slide.new': ({ title }) => { deck.slides.push(String(title)); return { index: deck.slides.length - 1 }; },
    'insert.picture': ({ data, name }) => { deck.slides.push(name + ':' + Buffer.from(String(data), 'base64').toString()); return { id: 9 }; },
    'edit.undo': () => { deck.slides.pop(); return null; },
    'document.inspect': () => ({ slides: deck.slides, title: deck.name.replace(/\.[^.]*$/, ''), path: deck.saved ? deck.name : null }),
  };
  /** What the next screenshots fail with, as DeckCraft words it. */
  const window_: { refuses?: string } = {};
  const page = framedEditor({
    api: { deckcraft: {
      execute: async (command: string, params: Record<string, unknown>) => {
        const run = commands[command];
        if (!run) throw new Error('unknown command `' + command + '`');
        return run(params);
      },
      screenshot: async () => {
        if (window_.refuses) throw new Error(window_.refuses);
        return { data: base64('picture of ' + deck.slides.join('|')) };
      },
      uiInspect: async () => ({ documents: [...behind, deck] }),
      request: async (method: string) => {
        assert.equal(method, 'ui.render');
        return { png: base64('slide render of ' + deck.slides.join('|')) };
      },
    } },
    opened: ({ type, name, bytes }) => {
      assert.equal(type, 'deckcraft:open');
      Object.assign(deck, { name, slides: decode(new Uint8Array(bytes)).split('|'), saved: true });
    },
  });
  const editor = createEditorDocument(page.frame);
  page.post({ type: 'deckcraft:ready' });
  return { deck, page, editor, window_ };
}
const talk = (): EditorDocument => ({ name: 'Talk.pptx', bytes: encode('one|two') });

test('a file is opened by message and saved through DeckCraft\'s own Save', async () => {
  const { editor } = deckcraft();
  await editor.open(talk());
  const saved = await editor.save();
  assert.equal(saved.name, 'Talk.pptx');
  assert.equal(decode(saved.bytes), 'one|two');
});

test('a picture goes onto the current slide, and is a change to save', async () => {
  const { deck, editor } = deckcraft();
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => undefined });
  await editor.open(talk());
  await editor.open({ name: 'Logo.png', bytes: encode('picture') });
  assert.deepEqual(deck.slides, ['one', 'two', 'Logo.png:picture']);
  assert.deepEqual([deck.name, heard], ['Talk.pptx', ['changed']]);
});

test('commands change the open presentation, and revert takes back exactly the last run', async () => {
  const { deck, editor } = deckcraft();
  await editor.open(talk());
  const results = await editor.commands!.run([{ command: 'slide.new', params: { title: 'a' } }, { command: 'slide.new', params: { title: 'b' } }]);
  assert.deepEqual(results, ['{"index":2}', '{"index":3}']);
  const look = await editor.commands!.look();
  assert.equal(decode(look.picture!), 'picture of one|two|a|b');
  assert.match(look.text, /"slides"/);
  await editor.commands!.revert();
  assert.deepEqual(deck.slides, ['one', 'two']);
  await assert.rejects(editor.commands!.revert(), /no AI edit/);
});

test('revert is refused, and undoes nothing, once a run opened or switched to another presentation', async () => {
  const { deck, editor } = deckcraft();
  await editor.open(talk());
  await editor.commands!.run([{ command: 'file.new', params: {} }, { command: 'slide.new', params: { title: 'a' } }]);
  await assert.rejects(editor.commands!.revert(), /opened or switched to another document/);
  assert.deepEqual(deck.slides, ['title', 'a']);
  await editor.commands!.run([{ command: 'window.next', params: {} }]);
  await assert.rejects(editor.commands!.revert(), /opened or switched to another document/);
  assert.deepEqual(deck.slides, ['one', 'two']);
});

test('saving a new presentation for the first time does not read as a switch to another', async () => {
  const { deck, editor } = deckcraft();
  await editor.commands!.run([{ command: 'slide.new', params: { title: 'a' } }, { command: 'file.save', params: {} }]);
  await editor.commands!.revert();
  assert.deepEqual(deck.slides, ['title']);
});

test('a page that draws no frame is pictured by rendering its slide', async () => {
  const { editor, window_ } = deckcraft();
  window_.refuses = 'no frame was presented (screen locked or window hidden); use ui.render';
  const look = await editor.commands!.look();
  assert.equal(decode(look.picture!), 'slide render of title');
  assert.match(look.text, /"slides"/);
});

test('another screenshot failure costs only the picture, and the run before it can still be reverted', async () => {
  const { deck, editor, window_ } = deckcraft();
  await editor.commands!.run([{ command: 'slide.new', params: { title: 'a' } }]);
  window_.refuses = 'the screenshot could not be encoded';
  const look = await editor.commands!.look();
  assert.deepEqual([look.picture, look.missing], [undefined, 'the screenshot could not be encoded']);
  assert.match(look.text, /"slides"/);
  await editor.commands!.revert();
  assert.deepEqual(deck.slides, ['title']);
});

test('revert leaves the presentation alone once the owner has changed it', async () => {
  const { deck, editor } = deckcraft();
  await editor.commands!.run([{ command: 'slide.new', params: { title: 'a' } }]);
  deck.slides.push('by hand');
  await assert.rejects(editor.commands!.revert(), /changed after the last AI edit/);
  assert.deepEqual(deck.slides, ['title', 'a', 'by hand']);
});

test('a refused command names the step, and what ran before it can be reverted', async () => {
  const { deck, editor } = deckcraft();
  const steps = [{ command: 'slide.new', params: { title: 'a' } }, { command: 'slide.fold', params: {} }];
  await assert.rejects(editor.commands!.run(steps), /Step 2 \(slide\.fold\) failed: unknown command `slide\.fold`\. The 1 before it ran/);
  await editor.commands!.revert();
  assert.deepEqual(deck.slides, ['title']);
});

test('the owner\'s Save asks Studio to save, an export is handed over, and other pages are ignored', () => {
  const { page, editor } = deckcraft();
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save'), exported: file => heard.push(file.name) });
  const file = { bytes: encode('x').buffer };
  page.post({ type: 'deckcraft:dirty', dirty: true });
  page.post({ type: 'deckcraft:save', name: 'Talk.deckcraft', saveAs: true, ...file });
  page.post({ type: 'deckcraft:save', name: 'Talk.deckcraft', saveAs: false, ...file });
  page.post({ type: 'deckcraft:save', name: 'Talk.pdf', saveAs: false, ...file });
  page.post({ type: 'deckcraft:save', name: 'Talk.pptx', saveAs: false, ...file });
  page.post({ type: 'deckcraft:save', name: 'Evil.pdf', saveAs: false, ...file }, { origin: 'http://elsewhere.test' });
  page.post({ type: 'deckcraft:save', name: 'Evil.pdf', saveAs: false, ...file }, { source: {} });
  assert.deepEqual(heard, ['changed', 'save', 'save', 'Talk.pdf', 'Talk.pptx']);
});

test('it turns light or dark with Studio by DeckCraft\'s own view command', async () => {
  const sent: unknown[] = [];
  const editor = createEditorDocument(framedEditor({ api: { deckcraft: { execute: async (command: string, params: object) => { sent.push([command, params]); } } } }).frame);
  await editor.theme!('light');
  await editor.theme!('dark');
  assert.deepEqual(sent, [['view.dark', { on: false }], ['view.dark', { on: true }]]);
});
