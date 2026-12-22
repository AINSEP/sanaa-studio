import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { asset, craftJob } from '@sanaa/contracts';
import type { Browser, Page } from 'playwright-core';
import { editorCases, type EditorCase } from './cases.js';
import { writeSamples } from './samples.js';
import { drawnShare, editorReady, installModule, launchBrowser, openPage, startStudio, type Studio } from './studio.js';

/*
 * Every pinned editor in Studio, in a real browser: it installs, draws, and where Studio supports it opens a Library
 * file, takes a command and saves. One browser and one Studio for all cases, a fresh context for each.
 * `SANAA_EDITORS=deckcraft,pdfcraft` runs some of them.
 */
const chosen = process.env.SANAA_EDITORS?.split(',');
const cases = editorCases.filter(entry => !chosen || chosen.includes(entry.id));
let browser: Browser;
let studio: Studio;
let root: string;
let sample: (name: string) => string;

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'sanaa-editors-'));
  [browser, studio, sample] = await Promise.all([launchBrowser(), startStudio(join(root, 'data')), writeSamples(root)]);
});
after(async () => {
  await browser?.close();
  await studio?.stop();
  await rm(root, { recursive: true, force: true });
});

type Looked = { content: { text?: string; data?: string }[] };
const editorPath = (id: string) => '/modules/' + id + '/editor';

/** The page's own complaints about Studio's content policy: an editor that needs more than it gets. */
function policyErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', message => { if (/Content Security Policy/.test(message.text())) errors.push(message.text()); });
  return errors;
}
/** Whether leaving Studio now would ask first. */
const asksBeforeLeaving = (page: Page) => page.evaluate(() => {
  const leaving = new Event('beforeunload', { cancelable: true });
  dispatchEvent(leaving);
  return leaving.defaultPrevented;
});

for (const entry of cases) {
  test(entry.id + ' installs, draws, and works on a document', { timeout: 300_000 }, async () => {
    await installModule(studio, entry.id);
    const page = await openPage({ browser, studio, path: editorPath(entry.id) });
    const refused = policyErrors(page);
    try {
      await editorReady(page, entry.id);
      const drawn = await drawnShare(page, entry.id);
      assert.ok(drawn > 0.02, 'The editor drew next to nothing: ' + drawn);
      if (entry.steps) await workOnDocument(entry, page);
      assert.deepEqual(refused, []);
    } finally {
      await page.context().close();
    }
  });
}

async function workOnDocument(entry: EditorCase, page: Page) {
  const call = (name: string, input: object) => studio.call(entry.namespace + '.document.' + name, input);
  const source = await sourceOf(entry);
  if (source) await call('open', { assetId: source.id });
  const look = async (name: string, input: object) => (await call(name, input) as Looked).content.map(part => part.text ?? part.data);
  const [text, picture] = await look('look', {});
  const [editedText, editedPicture] = await look('edit', { steps: entry.steps });
  assert.notEqual(editedText, text, 'The command changes what the editor says.');
  if (!entry.sameLook) assert.notEqual(editedPicture, picture, 'The command changes the picture.');
  assert.equal(await asksBeforeLeaving(page), true, 'An unsaved AI edit asks before the page is left.');
  if (!entry.saved) return;
  const id = randomUUID();
  await call('save', { id });
  assert.equal(await asksBeforeLeaving(page), false, 'A saved document does not.');
  const saved = asset.parse(await studio.call('asset.get', { id }));
  assert.equal(saved.mime, entry.saved.mime);
  assert.match(saved.name, entry.saved.name);
  assert.deepEqual(saved.provenance?.sourceIds, source ? [source.id] : []);
  await call('open', { assetId: id });
}

/** The Library file the editor opens, imported or made by the module itself. */
async function sourceOf({ sample: name, make, namespace }: EditorCase) {
  if (name) return studio.importFile(sample(name));
  if (!make) return undefined;
  const id = randomUUID();
  await studio.call(make.tool, { id, ...make.input });
  for (;;) {
    const { state, message } = craftJob.pick({ state: true, message: true }).strip().parse(await studio.call(namespace + '.job.get', { id }));
    if (state === 'succeeded') return { id };
    if (state === 'failed' || state === 'cancelled') throw new Error(make.tool + ': ' + message);
    await wait(300);
  }
}

const shared = cases.length === editorCases.length;

test('an editor keeps its document while the owner is on other pages and in another editor', { skip: !shared, timeout: 180_000 }, async () => {
  const page = await openPage({ browser, studio, path: editorPath('deckcraft') });
  try {
    const frame = await editorReady(page, 'deckcraft');
    await studio.call('deck.document.edit', { steps: [{ command: 'slide.new', params: { title: 'Still here' } }] });
    const go = (path: string) => page.locator('a[href$="' + path + '"]').first().click();
    await go(editorPath('photocraft'));
    await editorReady(page, 'photocraft');
    await go('/library');
    await go(editorPath('deckcraft'));
    assert.equal(frame.isDetached(), false);
    const looked = await studio.call('deck.document.look', {}) as { content: { text?: string }[] };
    assert.match(looked.content[0]!.text!, /Still here/);
  } finally {
    await page.context().close();
  }
});

test('keys typed in an editor reach it, and Studio leaves them alone', { skip: !shared, timeout: 120_000 }, async () => {
  const page = await openPage({ browser, studio, path: editorPath('deckcraft') });
  try {
    const frame = await editorReady(page, 'deckcraft');
    await studio.call('deck.document.edit', { steps: [{ command: 'slide.new', params: { title: 'Undo me' } }] });
    await frame.locator('canvas').click({ position: { x: 600, y: 5 } });
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await page.waitForTimeout(1_000);
    const looked = await studio.call('deck.document.look', {}) as { content: { text?: string }[] };
    assert.doesNotMatch(looked.content[0]!.text!, /Undo me/);
  } finally {
    await page.context().close();
  }
});
