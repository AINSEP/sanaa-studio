import assert from 'node:assert/strict';

import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { libraryPage } from '@sanaa/contracts';
import type { Frame, Page } from 'playwright-core';
import type { EditorCase } from './cases.js';
import { editorPicture, editorReady, type Studio } from './studio.js';

/*
 * "Reload to match theme" in the real editors that read light or dark only when they start. What may be thrown away is
 * each editor's own behaviour, so the refusals are made in the editor itself, as an owner would.
 */

type Suite = {
  cases: readonly EditorCase[];
  open(path: string): Promise<{ browserPage: Page; studio: Studio }>;
  source(entry: EditorCase): Promise<{ id: string } | undefined>;
};

const button = '[data-agent-element="editor-reload-theme"]';
type Looked = { content: { text?: string }[] };

/** One dialog of each editor's own, by its shortcut. */
const dialog: Record<string, string> = { designcraft: 'Control+n', materialcraft: 'Control+Shift+e', texturecraft: 'Control+n' };

/**
 * What a look says about the project itself. MaterialCraft's also tells how long its render took and what else is open,
 * and is cut off for length, so its graph's comments and connections are read out of it.
 */
function contents(id: string, said: string) {
  if (id !== 'materialcraft') return said;
  const graph = /"comments":\[.*?\],"connections":\[.*?\]/.exec((JSON.parse(said) as { state: string }).state)?.[0];
  assert.ok(graph, 'MaterialCraft said nothing about its graph.');
  return graph;
}

export function themeReloadTests(suite: Suite) {
  for (const entry of suite.cases.filter(candidate => candidate.startupTheme)) reloadsItsProject(suite, entry);
  otherWork(suite);
  elsewhere(suite);
}

/** The editor in dark Studio, with a Library project open and an AI edit on it that is not saved. */
async function inProject({ open, source }: Pick<Suite, 'open' | 'source'>, entry: EditorCase, run: (on: Working) => Promise<void>) {
  const { id, namespace } = entry;
  const { browserPage: page, studio } = await open('/modules/' + id + '/editor');
  try {
    await editorReady(page, id);
    const item = (await source(entry))!;
    await studio.call(namespace + '.document.open', { assetId: item.id });
    await studio.call(namespace + '.document.edit', { steps: entry.steps });
    const look = async () => contents(id, (await studio.call(namespace + '.document.look', {}) as Looked).content[0]!.text!);
    const projects = async () => libraryPage.parse(await studio.call('library.list', { limit: 100 })).items.length;
    await mark(page, id);
    await run({ page, studio, look, projects });
  } finally {
    await page.context().close();
  }
}

function reloadsItsProject({ open, source }: Suite, entry: EditorCase) {
  const { id } = entry;
  const working = (run: (on: Working) => Promise<void>) => inProject({ open, source }, entry, run);

  test(id + ' reloads to match Studio\'s theme and reopens the saved project', { timeout: 400_000 }, () => working(async on => {
    const { page } = on;
    const before = await on.look();
    const count = await on.projects();
    const dark = (await editorPicture(page, id)).brightness;
    assert.equal(await page.locator(button).count(), 0, 'Nothing is offered while the modes match.');
    await turn(page, 'light');
    await page.getByText('Reloading clears the editor’s undo history.').waitFor();
    await page.waitForTimeout(1_000);
    assert.equal(await marked(page, id), true, 'With the setting off, the theme alone reloads nothing.');
    await page.locator(button).click();
    await reloaded(page, id, dark);
    assert.equal(await on.projects(), count + 1, 'The project was saved to the Library first.');
    assert.equal(await on.look(), before, 'The same project is open again, with the edit.');
    if (id === 'materialcraft') assert.match(before, /Surface detail/);
    await page.locator(button).waitFor({ state: 'detached' });
  }));

  test(id + ' is left as it is while a dialog is open in it', { timeout: 400_000 }, () => working(async on => {
    const { page } = on;
    const count = await on.projects();
    await press(page, id, dialog[id]!);
    await turn(page, 'light');
    await page.locator(button).click();
    await page.getByRole('alert').filter({ hasText: 'Not reloaded.' }).waitFor({ timeout: 120_000 });
    assert.equal(await marked(page, id), true);
    assert.equal(await on.projects(), count);
  }));

  test(id + ' reloads by itself on a theme change once the owner turns that on', { timeout: 400_000 }, () => working(async on => {
    const { page, studio } = on;
    const before = await on.look();
    const dark = (await editorPicture(page, id)).brightness;
    await studio.call('studio.settings.set', { reloadEditorsOnTheme: true });
    try {
      await turn(page, 'light');
      await reloaded(page, id, dark);
      assert.equal(await on.look(), before);
    } finally {
      await studio.call('studio.settings.set', { reloadEditorsOnTheme: false });
    }
  }));
}

/** Work a reload would lose that saving the front document does not cover. */
function otherWork({ cases, open, source }: Suite) {
  const has = (id: string) => cases.find(entry => entry.id === id);
  async function inEditor(id: string, run: (page: Page, studio: Studio) => Promise<void>) {
    const { browserPage: page, studio } = await open('/modules/' + id + '/editor');
    try {
      await editorReady(page, id);
      await run(page, studio);
    } finally {
      await page.context().close();
    }
  }
  const refused = async (page: Page, id: string, reason: RegExp) => {
    await mark(page, id);
    await turn(page, 'light');
    await page.locator(button).click();
    await page.getByRole('alert').filter({ hasText: reason }).waitFor({ timeout: 120_000 });
    assert.equal(await marked(page, id), true);
  };

  test('DesignCraft with a second document open is left as it is', { skip: !has('designcraft'), timeout: 400_000 }, () => inEditor('designcraft', async (page, studio) => {
    for (const _ of [1, 2]) await studio.call('design.document.open', { assetId: (await source(has('designcraft')!))!.id });
    const look = async () => (await studio.call('design.document.look', {}) as Looked).content[0]!.text!;
    const before = await look();
    await refused(page, 'designcraft', /Another document is open/);
    assert.equal(await look(), before, 'The same document is still in front.');
  }));

  test('MaterialCraft with unsaved work in another package is left as it is', { skip: !has('materialcraft'), timeout: 400_000 }, () => inEditor('materialcraft', async (page, studio) => {
    const entry = has('materialcraft')!;
    await studio.call('material.document.open', { assetId: (await source(entry))!.id });
    await addComment(page);
    await studio.call('material.document.open', { assetId: (await source(entry))!.id });
    await refused(page, 'materialcraft', /Another document is open/);
  }));

  test('a MaterialCraft package that was never saved is left as it is', { skip: !has('materialcraft'), timeout: 400_000 }, () => inEditor('materialcraft', async page => {
    // Its Home window takes the first click.
    await (await frameOf(page, 'materialcraft')).locator('canvas').click({ position: { x: 1002, y: 121 } });
    await page.waitForTimeout(1_000);
    await addComment(page);
    await refused(page, 'materialcraft', /The project was not saved/);
  }));

  test('an editor nothing was done in reloads without saving anything', { skip: !has('texturecraft'), timeout: 400_000 }, () => inEditor('texturecraft', async (page, studio) => {
    const count = async () => libraryPage.parse(await studio.call('library.list', { limit: 100 })).items.length;
    const [before, dark] = [await count(), (await editorPicture(page, 'texturecraft')).brightness];
    await mark(page, 'texturecraft');
    await turn(page, 'light');
    await page.locator(button).click();
    await reloaded(page, 'texturecraft', dark);
    assert.equal(await count(), before);
  }));
}

/** Where the reload has to wait: another tab owns the settings, or the editor is not showing. */
function elsewhere({ cases, open, source }: Suite) {
  const entry = cases.find(candidate => candidate.id === 'texturecraft');

  test('an editor also open in another Studio tab is left as it is', { skip: !entry, timeout: 400_000 }, async () => {
    const { browserPage: page } = await open('/modules/texturecraft/editor');
    try {
      await editorReady(page, 'texturecraft');
      const second = await page.context().newPage();
      await second.goto(page.url());
      await editorReady(second, 'texturecraft');
      await page.bringToFront();
      await mark(page, 'texturecraft');
      await turn(page, 'light');
      await page.locator(button).click();
      await page.getByRole('alert').filter({ hasText: 'also open in another Studio tab' }).waitFor();
      assert.equal(await marked(page, 'texturecraft'), true);
    } finally {
      await page.context().close();
    }
  });

  test('a theme changed on another page reloads the editor when it next shows', { skip: !entry, timeout: 400_000 },
    () => inProject({ open, source }, entry!, async ({ page, studio, look }) => {
      const before = await look();
      const dark = (await editorPicture(page, 'texturecraft')).brightness;
      await studio.call('studio.settings.set', { reloadEditorsOnTheme: true });
      try {
        await page.locator('.studio-nav a[href$="/library"]').first().click();
        await turn(page, 'light');
        await page.waitForTimeout(2_000);
        const hidden = page.frames().find(frame => frame.url().includes('/editors/texturecraft/'))!;
        assert.equal(await hidden.evaluate(() => document.documentElement.dataset.browserTest), 'still here', 'A hidden editor is left until it shows.');
        await page.locator('[data-agent-element="nav-modules"]').click();
        await page.locator('.studio-modules-list a[href$="/modules/texturecraft/editor"]').click();
        await reloaded(page, 'texturecraft', dark);
        assert.equal(await look(), before);
      } finally {
        await studio.call('studio.settings.set', { reloadEditorsOnTheme: false });
      }
    }));
}

type Working = { page: Page; studio: Studio; look(): Promise<string>; projects(): Promise<number> };

async function turn(page: Page, scheme: 'light' | 'dark') {
  await page.locator('[data-agent-element="nav-scheme"]').click();
  await page.locator(`html[data-color-scheme="${scheme}"]`).waitFor();
}

const frameOf = (page: Page, id: string) => editorReady(page, id);
/** Left on the editor's page, so that a reload shows. */
const mark = async (page: Page, id: string) => (await frameOf(page, id)).evaluate(() => { document.documentElement.dataset.browserTest = 'still here'; });
const marked = async (page: Page, id: string) => (await frameOf(page, id)).evaluate(() => document.documentElement.dataset.browserTest === 'still here');

/** A new page of the editor is there, drawn light, and Studio has finished reopening in it. */
async function reloaded(page: Page, id: string, dark: number) {
  const deadline = Date.now() + 200_000;
  const isNew = async () => {
    const frame: Frame | undefined = page.frames().find(candidate => candidate.url().includes('/editors/' + id + '/'));
    return frame?.evaluate(() => document.documentElement.dataset.browserTest !== 'still here').catch(() => false);
  };
  while (!await isNew()) {
    assert.ok(Date.now() < deadline, id + ' was not reloaded: ' + await page.locator('.studio-editor-reload').allInnerTexts());
    await wait(250);
  }
  await editorReady(page, id);
  // Gone once the modes match and the reload, reopening included, is over.
  await page.locator(button).waitFor({ state: 'detached', timeout: 200_000 });
  while ((await editorPicture(page, id)).brightness < dark + 25) {
    assert.ok(Date.now() < deadline, id + ' did not start light.');
    await wait(250);
  }
}

async function press(page: Page, id: string, keys: string) {
  await (await frameOf(page, id)).locator('canvas').evaluate(canvas => (canvas as HTMLElement).focus());
  await page.keyboard.press(keys);
  await page.waitForTimeout(1_500);
}

/** By hand, with the graph toolbar's own button: MaterialCraft then holds unsaved changes. */
async function addComment(page: Page) {
  await page.waitForTimeout(1_000);
  await (await frameOf(page, 'materialcraft')).locator('canvas').click({ position: { x: 410, y: 112 } });
  await page.waitForTimeout(1_000);
}

