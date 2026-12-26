// Walks the packaged app's window in both colors at a wide and a narrow width, on a Studio page and an editor page,
// and checks that the left menu, the top menu row and the Modules list are there to be seen. It saves a picture of
// each state for a person to look at, and returns everything that failed.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { assertMenuRow, assertModules, assertRail } from '../../../development/test-support/shell-layout.mjs';

const schemes = ['dark', 'light'];
const widths = [1440, 900];
const height = 900;
const appearanceKey = 'sanaa.appearance';
// The editor whose engine is the smallest download.
const editor = 'soundcraft';
const installMs = 3 * 60_000;

export async function checkShell({ port, pictures }) {
  const failures = [];
  const check = (state, run) => run().catch(error => {
    failures.push(state + ': ' + error.message);
    console.error('Failed, ' + failures.at(-1));
  });
  await check('window', async () => {
    await mkdir(pictures, { recursive: true });
    // `noDefaults` leaves out a download setting that Electron refuses.
    const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { noDefaults: true });
    try { await walk({ page: studioWindow(browser), pictures, check }); }
    finally { await browser.close(); }
  });
  console.log('Checked the window: ' + failures.length + ' failed. Pictures are in ' + pictures);
  return failures;
}

function studioWindow(browser) {
  const page = browser.contexts().flatMap(context => context.pages()).find(candidate => candidate.url().startsWith('sanaa://studio/'));
  if (!page) throw new Error('The Studio window cannot be reached.');
  page.setDefaultTimeout(10_000);
  return page;
}

async function walk(window) {
  const { page } = window;
  const stored = await page.evaluate(key => localStorage.getItem(key), appearanceKey);
  const places = [{ name: 'library', path: '/library' }, await editorPlace(window)];
  try {
    for (const scheme of schemes) {
      for (const width of widths) {
        for (const place of places) await checkState(window, { scheme, width, place });
      }
    }
  } finally {
    await page.evaluate(({ key, value }) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value),
      { key: appearanceKey, value: stored });
  }
}

/** The editor, installed from the page as the Modules tab does. Where it cannot be, the module's page as not installed. */
async function editorPlace({ page }) {
  const job = await install(page).catch(error => ({ state: 'failed', message: error.message }));
  if (job.state === 'succeeded') return { name: 'editor', path: '/modules/' + editor + '/editor' };
  console.log('::warning::No editor engine could be installed here, so no editor page is checked, only its module as not installed. ' + job.message);
  return { name: 'not-installed', path: '/modules#' + editor };
}

async function install(page) {
  const call = async (id, input) => {
    const reply = await page.evaluate(async body => {
      const response = await fetch('/api/tools/call', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      return response.json();
    }, JSON.stringify({ id, input }));
    if (!reply.ok) throw new Error(JSON.stringify(reply));
    return reply.value;
  };
  const end = Date.now() + installMs;
  let job = await call('modules.engine.install', { id: editor });
  while (job.state === 'running') {
    if (Date.now() > end) throw new Error('The download did not finish.');
    await wait(1000);
    job = await call('modules.engine.job.get', { id: job.id });
  }
  return job;
}

async function checkState({ page, pictures, check }, { scheme, width, place }) {
  const state = [scheme, width, place.name].join('-');
  const picture = name => page.screenshot({ path: join(pictures, name + '.png') });
  await check(state, async () => {
    await open(page, { scheme, width, path: place.path });
    await picture(state);
  });
  await check(state + ' left menu', async () => {
    await park(page, width);
    await assertRail(page, { painted: true });
  });
  await check(state + ' top menu', async () => {
    await park(page, width);
    await assertMenuRow(page, { painted: true });
  });
  await check(state + ' Modules list', async () => {
    await openModules(page);
    await picture(state + '-modules');
    await assertModules(page, { painted: true });
  });
}

async function open(page, { scheme, width, path }) {
  await page.setViewportSize({ width, height });
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: appearanceKey, value: JSON.stringify({ scheme }) });
  await page.goto('sanaa://studio' + path);
  // An address that differs only after its `#` does not load again by itself, and the colors are read on load.
  await page.reload();
  await page.locator('[data-agent-element="nav-modules"]').waitFor();
  if (path.endsWith('/editor')) await editorShown(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function editorShown(page) {
  await page.locator('iframe[src*="/editors/' + editor + '/"]').waitFor({ timeout: 60_000 });
  // How far the editor gets without a graphics card is not this check's business; the menus around it are.
  await page.locator('.studio-editor[data-active="true"] .studio-editor-loading').waitFor({ state: 'detached', timeout: 60_000 })
    .catch(() => console.log('The editor did not finish loading; the menus around it are checked as they are.'));
}

/** The pointer rests where it opens nothing, and the list it may have opened has closed. */
async function park(page, width) {
  await page.mouse.move(width / 2, height - 2);
  await page.locator('.studio-modules-list').waitFor({ state: 'hidden' });
}

async function openModules(page) {
  await park(page, page.viewportSize().width);
  await page.locator('[data-agent-element="nav-modules"]').click();
  await page.locator('.studio-modules-list .studio-modules-entry').first().waitFor();
  // On a heading the list stays open, with no item under the pointer.
  await page.locator('.studio-modules-group').first().hover();
}
