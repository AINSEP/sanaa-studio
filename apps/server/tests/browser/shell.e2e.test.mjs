import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import test from 'node:test';
import { resolve } from 'node:path';
import { launchBrowser, startStudio } from './studio.ts';
import { assertComposer, assertRail } from '../../../../development/test-support/shell-layout.mjs';
import { sampleAnswer, sampleTitle, shellFixture } from './shell-fixture.mjs';
import { snapshots } from './shell-picture.mjs';

async function checkMenus(page, snap) {
  await snap('rail', page.locator('.studio-nav'));
  await snap('menu-row', page.locator('.studio-menu-row'));
  const triggers = page.locator('.studio-menu-row [aria-haspopup="menu"]:visible');
  const popup = page.locator('.studio-menu-row .studio-menu-popup');
  let index = 0;
  for (const trigger of await triggers.all()) {
    await trigger.click();
    await popup.locator('.studio-menu-item').first().waitFor();
    await snap('menu-' + ++index, popup);
    await page.keyboard.press('Escape');
    await popup.waitFor({ state: 'hidden' });
    assert.ok(await trigger.evaluate(element => element === document.activeElement));
  }
  assert.ok(index >= 7, 'Top-level menus appear and open');
  await page.locator('[data-agent-element="nav-modules"]').click();
  const modules = page.locator('.studio-modules-list');
  await modules.getByRole('menuitem', { name: /get more modules|manage modules/i }).waitFor();
  await snap('modules', modules);
  await page.keyboard.press('Escape');
  await modules.waitFor({ state: 'hidden' });
}

async function checkSettings(page, snap) {
  await page.locator('[data-agent-element="nav-settings"]').click();
  const list = page.locator('.studio-settings .side-list');
  await list.getByRole('tab', { name: 'Appearance' }).click();
  await snap('settings-sections', list);
  await page.getByRole('tab', { name: 'Activity' }).click();
  const tabs = page.getByRole('tablist', { name: 'Activity filters' });
  await snap('settings-activity', tabs);
}

async function checkChat(page, snap) {
  const column = page.locator('.studio-column');
  await snap('chat-empty', column);
  const history = page.getByRole('button', { name: 'Chat history' });
  await history.click();
  const title = page.getByText(sampleTitle, { exact: true }).last();
  await title.waitFor();
  await snap('chat-list', page.locator('.jini-conv-menu'));
  await title.click();
  await page.getByText(sampleAnswer, { exact: true }).waitFor();
  await page.getByText(/used 1 tool/i).click();
  await page.getByText(/folder list|list folders/i).first().waitFor();
  await snap('chat-finished', column);
  await page.getByRole('button', { name: 'Chat settings' }).click();
  await snap('chat-settings', page.getByRole('dialog', { name: 'Chat settings' }));
}

async function openShell({ context, address, scheme, width }) {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await shellFixture(page, scheme);
  await page.goto(address + '/plugins');
  await page.getByRole('heading', { name: 'Plugins', exact: true }).waitFor();
  if (width < 1024) await page.locator('[data-agent-element="column-ai"]').click();
  await page.locator('.jini-composer').waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.mouse.move(400, 12);
  return page;
}

async function geometry(page) {
  if (process.env.SANAA_TEST_HIDDEN_RAIL_ICONS === '1') {
    await page.addStyleTag({ content: '.studio-nav .studio-nav-item svg { visibility: hidden !important }' });
  }
  await assertRail(page);
  await assertComposer(page);
}

async function runCase({ browser, address, scheme, width }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'en-US', timezoneId: 'UTC', reducedMotion: 'reduce' });
  try {
    const page = await openShell({ context, address, scheme, width });
    await geometry(page);
    if (process.env.SANAA_SHELL_GEOMETRY_ONLY === '1') return;
    const snap = snapshots(page, scheme + '-' + width);
    await checkMenus(page, snap);
    // Run settings after chat in a fresh page, so its dock and any modal never cover the settings list.
    await checkChat(page, snap);
    const settings = await context.newPage();
    await shellFixture(settings, scheme);
    await settings.goto(address + '/plugins');
    settings.setDefaultTimeout(5000);
    await checkSettings(settings, snapshots(settings, scheme + '-' + width));
  } finally {
    await context.close();
  }
}


test('Studio shell layouts', { timeout: 180_000 }, async t => {
  await mkdir('.cache', { recursive: true });
  const data = await mkdtemp(resolve('.cache/shell-browser-'));
  const studio = await startStudio(data);
  t.after(async () => {
    await studio.stop();
    await rm(data, { recursive: true, force: true });
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  for (const scheme of ['light', 'dark']) {
    for (const width of [1440, 900]) {
      await t.test(scheme + ' ' + width, () => runCase({ browser, address: studio.address, scheme, width }));
    }
  }
});

test('chat settings stay open when saved history finishes loading', { timeout: 30_000 }, async t => {
  const data = await mkdtemp(resolve('.cache/chat-settings-'));
  const studio = await startStudio(data);
  t.after(async () => { await studio.stop(); await rm(data, { recursive: true, force: true }); });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await shellFixture(page, 'light');
  const history = Promise.withResolvers();
  await page.route('**/api/tools/call', async route => {
    if (route.request().postDataJSON()?.id === 'chat.history') await history.promise;
    await route.fallback();
  });
  try {
    await page.goto(studio.address + '/plugins');
    const settings = page.getByRole('dialog', { name: 'Chat settings' });
    await page.getByRole('button', { name: 'Chat settings' }).click();
    await settings.waitFor();
    history.resolve();
    await page.locator('.jini-composer').waitFor();
    assert.ok(await settings.isVisible(), 'Loading a conversation must preserve the open settings dialog.');
  } finally { history.resolve(); }
});
