import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { asset, craftJob, editorColors, job, libraryPage } from '@sanaa/contracts';
import type { Browser, Page } from 'playwright-core';
import { editorCases, editorPage, type EditorCase } from './cases.js';
import { pixels, writeSamples } from './samples.js';
import { editorPicture, editorReady, installModule, launchBrowser, openPage, picture, startStudio, type Studio } from './studio.js';
import { themeReloadTests } from './theme-reload.js';

/*
 * Every pinned editor in Studio, in a real browser: it installs, draws, follows Studio's light and dark where its
 * manifest says so, and where Studio supports it opens a Library file, takes a command and saves. One browser and one Studio for all cases, a fresh context for each.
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
  browser = await launchBrowser();
  studio = await startStudio(join(root, 'data'));
  sample = await writeSamples(root);
});
after(async () => {
  await browser?.close();
  await studio?.stop();
  if (root) await rm(root, { recursive: true, force: true });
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
      const { drawn } = await editorPicture(page, entry.id);
      assert.ok(drawn > 0.02, 'The editor drew next to nothing: ' + drawn);
      if (!entry.startupTheme) await wearsScheme(entry, page);
      if (entry.steps) await workOnDocument(entry, page);
      assert.deepEqual(refused, []);
    } finally {
      await page.context().close();
    }
  });
}

/** The rise in mean brightness, of 255, that counts as light. A page or picture that stays as it is leaves ample room. */
const lighter = 25;

for (const entry of cases) {
  if (!entry.startupTheme) continue;
  // Installed by the editor's own test above.
  test(entry.id + ' startup theme follows Studio only on opening', { timeout: 180_000 }, async () => {
    const page = await openPage({ browser, studio, path: '/library' });
    try { await wearsStartupTheme(entry, page); }
    finally { await page.context().close(); }
  });
}

// Installed by each editor's own test above.
themeReloadTests({ cases, source: sourceOf, open: async path => ({ browserPage: await openPage({ browser, studio, path }), studio }) });

async function wearsStartupTheme({ id, startupTheme }: EditorCase, page: Page) {
  const { key, value, keep } = startupTheme!;
  const { light, colors = editorColors } = await editorPage(id);
  assert.ok(light);
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key, value });
  await page.goto(new URL(editorPath(id), page.url()).href);
  const frame = await editorReady(page, id);
  const sample = async () => (await editorPicture(page, id)).brightness;
  const dark = await reading(sample, (now, before) => Math.abs(now - before) < 1, id + ' never held still');
  await wearsSurface(page, colors.surface, true);
  await frame.evaluate(() => { document.documentElement.dataset.browserTest = 'still here'; });
  await turn(page, 'light');
  await wearsSurface(page, colors.surface, true);
  assert.equal(await frame.locator('html').getAttribute('data-browser-test'), 'still here', 'Changing Studio’s scheme keeps the loaded frame.');
  await checkSecondTab(page, { id, key, surface: colors.surface });
  await page.reload();
  await editorReady(page, id);
  await reading(sample, now => now > dark + lighter, id + ' did not start light');
  await wearsSurface(page, light.surface, true);
  await turn(page, 'dark');
  await wearsSurface(page, light.surface, true);
  assert.match(await page.evaluate(key => localStorage.getItem(key) ?? '', key), keep);
}

async function checkSecondTab(page: Page, { id, key, surface }: { id: string; key: string; surface: string }) {
  const saved = await page.evaluate(key => localStorage.getItem(key), key);
  const second = await page.context().newPage();
  try {
    await second.goto(page.url());
    await editorReady(second, id);
    await wearsSurface(second, surface, true);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), key), saved, 'An open editor owns its settings.');
  } finally {
    await second.close();
  }
}

async function turn(page: Page, scheme: 'light' | 'dark') {
  await page.locator('[data-agent-element="nav-scheme"]').click();
  await page.locator(`html[data-color-scheme="${scheme}"]`).waitFor();
}

/** An editor with `light` colours turns light and back with Studio; any other stays dark, and so does the menu row over it. */
async function wearsScheme({ id, opensBeside }: EditorCase, page: Page) {
  const { light, colors = editorColors } = await editorPage(id);
  if (!light) {
    await turn(page, 'light');
    const { brightness } = await picture(page, page.locator('.studio-menu-row'));
    assert.ok(brightness < 128, id + ' has a light menu row over its dark editor: ' + brightness);
    return turn(page, 'dark');
  }
  const frame = async () => (await editorPicture(page, id)).brightness;
  // The editor was asked to be dark when its page got ready; start once it holds still.
  const dark = await reading(frame, (now, before) => Math.abs(now - before) < 1, id + ' never held still');
  await turn(page, 'light');
  await reading(frame, now => now > dark + lighter, id + ' did not turn light from ' + dark);
  await wearsSurface(page, light.surface);
  if (opensBeside) await assertBeside(page, id);
  await turn(page, 'dark');
  await reading(frame, now => now < dark + lighter / 2, id + ' did not turn back to ' + dark);
  await wearsSurface(page, colors.surface);
  assert.equal(await asksBeforeLeaving(page), false, 'A theme change is not an edit.');
}

/** Studio's navigation and chat are painted in the open editor's own colour. */
async function wearsSurface(page: Page, surface: string, includesMenu = false) {
  const rgb = 'rgb(' + [1, 3, 5].map(index => Number.parseInt(surface.slice(index, index + 2), 16)).join(', ') + ')';
  const parts = ['.studio-nav', '.studio-column'];
  if (includesMenu) parts.push('.studio-menu-row');
  for (const part of parts) {
    assert.equal(await page.locator(part).evaluate(element => getComputedStyle(element).backgroundColor), rgb, part);
  }
}

async function assertBeside(page: Page, id: string) {
  const editor = (await page.locator(`iframe[src*="/editors/${id}/"]`).boundingBox())!;
  const chat = (await page.locator('.studio-column').boundingBox())!;
  assert.ok(editor.x + editor.width <= chat.x + 1, 'The chat covers part of ' + id);
}

/** Read until a reading passes, and give it. */
async function reading(read: () => Promise<number>, passes: (now: number, before: number) => boolean, failure: string) {
  const deadline = Date.now() + 30_000;
  for (let before = await read();;) {
    await wait(250);
    const now = await read();
    if (passes(now, before)) return now;
    assert.ok(Date.now() < deadline, failure + ': ' + now);
    before = now;
  }
}

async function workOnDocument(entry: EditorCase, page: Page) {
  const call = (name: string, input: object) => studio.call(entry.namespace + '.document.' + name, input);
  const source = await sourceOf(entry);
  if (source) await call('open', { assetId: source.id });
  // Only the first look at a blankStart editor may go unpictured; after the edit there must be a picture.
  const look = async (name: string, input: object, mayLackPicture = false) => {
    const [said, seen] = (await call(name, input) as Looked).content;
    if (!seen) assert.ok(mayLackPicture, entry.id + ' ' + name + ' gave no picture: ' + said?.text);
    return [said?.text, seen?.data];
  };
  const [text, picture] = await look('look', {}, entry.blankStart);
  const [editedText, editedPicture] = await look('edit', { steps: entry.steps });
  assert.notEqual(editedText, text, 'The command changes what the editor says.');
  if (!entry.sameLook) assert.notEqual(editedPicture, picture, 'The command changes the picture.');
  assert.equal(await asksBeforeLeaving(page), true, 'An unsaved AI edit asks before the page is left.');
  if (!entry.saved) return;
  const id = randomUUID();
  await call('save', { id });
  assert.equal(await asksBeforeLeaving(page), false, 'A saved document does not.');
  const saved = await item(id);
  assert.equal(saved.mime, entry.saved.mime);
  assert.match(saved.name, entry.saved.name);
  assert.deepEqual(saved.provenance?.sourceIds, source ? [source.id] : []);
  await call('open', { assetId: id });
}

/** The Library file the editor opens, imported or made by the module itself. */
async function sourceOf({ sample: name, make, namespace }: EditorCase) {
  if (name) return studio.importFile(sample(name));
  if (!make) return undefined;
  return makeItem(make.tool, namespace + '.job.get', make.input);
}

/** Run a tool that files its result in the Library as a job, and give the new item. */
async function makeItem(tool: string, status: string, input: Readonly<Record<string, unknown>>) {
  const id = randomUUID();
  await studio.call(tool, { id, ...input });
  for (;;) {
    const { state, message } = craftJob.pick({ state: true, message: true }).strip().parse(await studio.call(status, { id }));
    if (state === 'succeeded') return { id };
    if (state === 'failed' || state === 'cancelled') throw new Error(tool + ': ' + message);
    await wait(300);
  }
}
const item = async (id: string) => asset.parse(await studio.call('asset.get', { id }));

const shared = cases.length === editorCases.length;

test('an editor keeps its document while the owner is on other pages and in another editor', { skip: !shared, timeout: 180_000 }, async () => {
  const page = await openPage({ browser, studio, path: editorPath('deckcraft') });
  try {
    const frame = await editorReady(page, 'deckcraft');
    await studio.call('deck.document.edit', { steps: [{ command: 'slide.new', params: { title: 'Still here' } }] });
    const openModule = async (id: string) => {
      await page.locator('[data-agent-element="nav-modules"]').click();
      await page.locator('.studio-modules-list a[href$="' + editorPath(id) + '"]').click();
    };
    await openModule('photocraft');
    await editorReady(page, 'photocraft');
    await page.locator('.studio-nav a[href$="/library"]').first().click();
    await openModule('deckcraft');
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

test('a still from a video is changed in PhotoCraft and remembers where it came from', { skip: !shared, timeout: 180_000 }, async () => {
  const clip = await studio.importFile(sample('clip.mp4'));
  const still = await stillOf(clip.id);
  const page = await openPage({ browser, studio, path: '/library' });
  try {
    // A click on the card opens the viewer over the page. Its Details button, shown on hover, opens the column.
    await page.locator('[data-agent-element="asset-' + still + '"]').hover();
    await page.locator('[data-agent-element="library-details-' + still + '"]').click();
    const opened = page.waitForResponse(response => response.request().postData()?.includes('photo.document.open') ?? false, { timeout: 120_000 });
    await page.getByRole('button', { name: 'Open in PhotoCraft' }).click();
    assert.equal((await opened).ok(), true);
    await studio.call('photo.document.edit', { steps: [{ command: 'image.adjustments.invert', params: {} }] });
    const id = randomUUID();
    await studio.call('photo.document.save', { id });
    assert.deepEqual((await item(id)).provenance?.sourceIds, [still]);
    assert.deepEqual((await item(still)).provenance?.sourceIds, [clip.id]);
    const [before_, after_] = [join(root, 'before.png'), join(root, 'after.psd')];
    await writeFile(before_, await studio.read(still));
    await writeFile(after_, await studio.read(id));
    const [was, now] = await Promise.all([pixels(before_), pixels(after_)]);
    assert.equal(now.length, was.length);
    assert.ok(now.every((value, at) => Math.abs(value - (255 - was[at]!)) <= 2), 'Every pixel is inverted.');
  } finally {
    await page.context().close();
  }
});

async function stillOf(assetId: string) {
  const id = randomUUID();
  await studio.call('video.poster', { id, assetId, atMs: 1_000 });
  for (;;) {
    const found = job.parse(await studio.call('video.job.get', { id }));
    if (found.state === 'succeeded') return found.result!.assetId!;
    if (found.state === 'failed' || found.state === 'cancelled') throw new Error('video.poster: ' + found.message);
    await wait(300);
  }
}

test('SoundCraft shrinks to keep its transport buttons in a narrower window', { skip: !cases.some(entry => entry.id === 'soundcraft'), timeout: 180_000 }, async () => {
  // Installed by the editor's own test above.
  const page = await openPage({ browser, studio, path: editorPath('soundcraft') });
  const element = page.locator('iframe[src*="/editors/soundcraft/"]');
  const zoom = () => element.evaluate(frame => Number(getComputedStyle(frame).zoom));
  const shots = process.env.SANAA_SHOTS;
  const shoot = async (name: string) => { if (shots) await page.screenshot({ path: join(shots, name + '.png') }); };
  const resize = async (width: number) => {
    const before = await zoom();
    await page.setViewportSize({ width, height: 900 });
    return reading(zoom, (now, last) => now === last && now !== before, 'SoundCraft did not settle at ' + width);
  };
  try {
    const frame = await editorReady(page, 'soundcraft');
    await page.locator('.studio-column').waitFor();
    assert.equal(await zoom(), 0.7);
    await studio.call('sound.document.edit', { steps: [{ command: 'track.new', params: { count: 1, name: 'Narrow' } }] });
    await frame.evaluate(() => { document.documentElement.dataset.browserTest = 'still here'; });
    await shoot('soundcraft-1440');
    const narrow = await resize(1236);
    assert.ok(narrow < 0.7 && narrow >= 0.6, 'Drawn at ' + narrow);
    assert.ok(await frame.evaluate(() => innerWidth) >= 1266, 'The toolbar is still cut off.');
    await assertBeside(page, 'soundcraft');
    assert.equal(await frame.locator('html').getAttribute('data-browser-test'), 'still here', 'Resizing keeps the loaded frame.');
    const [said] = (await studio.call('sound.document.look', {}) as Looked).content;
    assert.match(said?.text ?? '', /Narrow/, 'The open document is still there.');
    await wait(1_000);
    await shoot('soundcraft-1236');
    assert.equal(await resize(1440), 0.7);
  } finally {
    await page.context().close();
  }
});

test('a new MaterialCraft material is saved to the Library and opens again', { skip: !cases.some(entry => entry.id === 'materialcraft'), timeout: 600_000 }, async () => {
  // Installed by the editor's own test above.
  const packages = async () => libraryPage.parse(await studio.call('library.list', { limit: 100 })).items.filter(({ name }) => name.endsWith('.mcraft'));
  const before = new Set((await packages()).map(({ id }) => id));
  const added = async () => (await packages()).filter(({ id }) => !before.has(id));
  const page = await openPage({ browser, studio, path: editorPath('materialcraft') });
  const choose = async (name: string, said: string) => {
    await page.locator('.studio-menu-row [data-fit="library"] button').click();
    await page.getByRole('menuitem', { name, exact: true }).click();
    await page.getByText(said).first().waitFor({ timeout: 240_000 });
  };
  let saved: string;
  try {
    await editorReady(page, 'materialcraft');
    await choose('New material', 'Created in the Library and opened.');
    const [created, ...others] = await added();
    assert.equal(others.length, 0, 'New material files one package.');
    await studio.call('material.document.edit', { steps: editorCases.find(entry => entry.id === 'materialcraft')!.steps });
    await choose('Save to Library', 'Saved to the Library as a new item.');
    const after_ = (await added()).filter(({ id }) => id !== created!.id);
    assert.equal(after_.length, 1, 'Save to Library files one more.');
    assert.deepEqual(after_[0]!.provenance?.sourceIds, [created!.id]);
    saved = after_[0]!.id;
  } finally {
    await page.context().close();
  }
  // A page that never held the package opens what was saved.
  const again = await openPage({ browser, studio, path: editorPath('materialcraft') });
  try {
    await editorReady(again, 'materialcraft');
    await studio.call('material.document.open', { assetId: saved });
    const [said] = (await studio.call('material.document.look', {}) as Looked).content;
    assert.match(said?.text ?? '', /Surface detail/, 'The edit is in the saved package.');
  } finally {
    await again.context().close();
  }
});

test('a VectorCraft drawing goes onto a DeckCraft slide', { skip: !shared, timeout: 180_000 }, async () => {
  const drawing = await studio.importFile(sample('shape.svg'));
  const picture = await makeItem('vector.export', 'vector.job.get', { assetId: drawing.id, format: 'png', scale: 2 });
  const page = await openPage({ browser, studio, path: editorPath('deckcraft') });
  try {
    await editorReady(page, 'deckcraft');
    await studio.call('deck.document.open', { assetId: picture.id });
    const id = randomUUID();
    await studio.call('deck.document.save', { id });
    assert.ok((await item(id)).provenance?.sourceIds.includes(picture.id));
    assert.deepEqual((await item(picture.id)).provenance?.sourceIds, [drawing.id]);
  } finally {
    await page.context().close();
  }
});
