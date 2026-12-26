import { sampleAnswer, sampleTitle } from './shell-fixture.mjs';

/** Wait until the page stops changing. */
export async function settle(page) {
  await page.evaluate(() => new Promise(done => {
    let timer;
    const observer = new MutationObserver(wait);
    const limit = setTimeout(finish, 3000);
    function wait() { clearTimeout(timer); timer = setTimeout(finish, 250); }
    function finish() { observer.disconnect(); clearTimeout(timer); clearTimeout(limit); done(); }
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    wait();
  }));
}

const namesOf = locator => locator.evaluateAll(elements => elements.map(element => element.getAttribute('aria-label') ?? element.textContent));

/** Every tab of the page, and the tabs those show. */
async function walkTabs(page, look) {
  const tabs = page.locator('.studio-main [role="tab"]:visible');
  const seen = new Set(await namesOf(page.locator('.studio-main [role="tab"][aria-selected="true"]:visible')));
  for (let turn = 0; turn < 24; turn += 1) {
    const names = await namesOf(tabs);
    const next = names.findIndex(each => !seen.has(each));
    if (next < 0) return;
    seen.add(names[next]);
    await tabs.nth(next).click();
    await look('tab ' + names[next]);
  }
}

/** A narrow window turns a side list of sections into a select. */
async function walkSections(page, look) {
  const select = page.locator('.studio-main select[aria-label$="sections"]:visible').first();
  if (!await select.count()) return;
  for (const value of await select.locator('option').evaluateAll(options => options.map(option => option.value))) {
    await select.selectOption(value);
    await look('section ' + value);
  }
}

async function walkDisclosures(page, look) {
  for (const drop of await page.locator('.studio-main details:not([open])').elementHandles()) {
    if (!await drop.isVisible()) continue;
    await drop.evaluate(element => { element.open = true; });
    await look('drop-down ' + await drop.evaluate(element => element.querySelector('summary')?.textContent ?? ''));
    await drop.evaluate(element => { element.open = false; });
  }
}

/** Every dialog the page holds, opened as the browser opens a modal one. */
async function walkDialogs(page, look) {
  const count = await page.locator('dialog:not([open])').count();
  for (let index = 0; index < count; index += 1) {
    const dialog = page.locator('dialog').nth(index);
    if (await dialog.evaluate(element => element.open)) continue;
    await dialog.evaluate(element => element.showModal());
    await look('dialog ' + (await dialog.getAttribute('aria-label') ?? index));
    await dialog.evaluate(element => element.close());
  }
}

/** Every visible button that says it opens a menu, list or dialog. */
async function walkPopups({ page, look, within }) {
  const triggers = page.locator(within + ' [aria-haspopup]:visible');
  const count = await triggers.count();
  for (let index = 0; index < count; index += 1) {
    const trigger = triggers.nth(index);
    if (await trigger.isDisabled()) continue;
    const [label] = await namesOf(trigger);
    await trigger.click();
    await look('menu ' + label);
    await page.keyboard.press('Escape');
  }
}

async function openColumn(page, side) {
  const button = page.locator('[data-agent-element="column-' + side + '"]:visible');
  if (!await button.count()) return false;
  await button.click();
  return true;
}

/** One page: itself, its tabs, drop-downs, dialogs, popups and Controls. */
export async function walkPage(page, look) {
  await look('page');
  await walkDisclosures(page, look);
  await walkDialogs(page, look);
  await walkPopups({ page, look, within: '.studio-main' });
  await walkTabs(page, look);
  await walkSections(page, look);
  if (await openColumn(page, 'controls')) await look('controls');
}

async function walkChat(page, look) {
  if (!await page.locator('.jini-composer:visible').count()) await openColumn(page, 'ai');
  await page.locator('.jini-composer').waitFor();
  await look('chat empty');
  await walkPopups({ page, look, within: '.studio-column' });
  await page.getByRole('button', { name: 'Chat history' }).click();
  const title = page.getByText(sampleTitle, { exact: true }).last();
  await title.waitFor();
  await look('chat list');
  await title.click();
  await page.getByText(sampleAnswer, { exact: true }).waitFor();
  await page.getByText(/used 1 tool/i).click();
  await look('chat finished');
  await page.getByRole('button', { name: 'Chat settings' }).click();
  await look('chat settings');
  await page.keyboard.press('Escape');
}

/** Studio's own parts around a page or an open editor. */
export async function walkShell(page, look) {
  await look('shell');
  await walkPopups({ page, look, within: '.studio-menu-row' });
  await page.locator('[data-agent-element="nav-modules"]').click();
  await page.locator('.studio-modules-list').waitFor();
  await look('modules drop-down');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.locator('dialog.command-palette[open]').waitFor();
  await look('command palette');
  await page.keyboard.press('Escape');
  await walkChat(page, look);
}

export async function walkRequest(page, look) {
  const request = page.locator('.flyout[role="dialog"]');
  await request.waitFor();
  await look('approval request');
  await request.locator('.approval-row button').first().click();
  await page.locator('.studio-toast').waitFor();
  await look('error toast');
  await page.locator('.studio-toast').evaluate(element => element.setAttribute('data-succeeded', 'true'));
  await look('success toast');
}
