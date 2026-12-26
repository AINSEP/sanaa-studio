import assert from 'node:assert/strict';

function inside(inner, outer) {
  return inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function box(locator, label) {
  const bounds = await locator.boundingBox();
  assert.ok(bounds && bounds.width >= 10 && bounds.height >= 10, label + ' has a visible box');
  assert.ok(await locator.evaluate(element => element.checkVisibility({ opacityProperty: true, visibilityProperty: true })), label + ' is painted');
  return bounds;
}

/** Runs the check on every entry, then fails once with everything that failed. */
async function everyOne(entries, check) {
  const failed = [];
  for (const entry of entries) await check(entry).catch(error => failed.push(error.message));
  assert.deepEqual(failed, []);
}

const labelOf = async item => await item.getAttribute('data-tooltip') ?? await item.getAttribute('aria-label') ?? (await item.innerText()).trim();
const iconOf = item => item.locator('svg, img, [class^="ri-"]').first();

async function assertApart(items) {
  const seen = [];
  await everyOne(items, async item => {
    const label = await labelOf(item);
    const bounds = await box(item, label);
    const covered = seen.some(previous => overlaps(bounds, previous));
    seen.push(bounds);
    assert.ok(!covered, label + ' does not cover another item');
  });
}

/** Something of the element shows on the screen: hiding it changes the pixels where it is. */
async function assertDrawn(page, element, label) {
  // The element itself: a locator that asks for visible elements would move on to the next one once this is hidden.
  const handle = await element.elementHandle();
  const clip = await handle.boundingBox();
  const shot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
  const shown = await shot();
  await handle.evaluate(node => node.style.setProperty('visibility', 'hidden', 'important'));
  try { assert.ok(!shown.equals(await shot()), label + ' is drawn on the screen'); }
  finally { await handle.evaluate(node => node.style.removeProperty('visibility')); }
}

/** The item's own icon where it has one or must have one, or else the item. */
async function assertShown({ page, item, window }, { icons, painted, scroll }) {
  // Asked without waiting: a list that closed on the way would otherwise cost a full timeout for every item left.
  assert.ok(await item.isVisible(), 'The item is still shown when its turn comes');
  if (scroll) await item.scrollIntoViewIfNeeded();
  const label = await labelOf(item);
  const bounds = await box(item, label);
  assert.ok(inside(bounds, window), label + ' fits inside the window');
  let drawn = item;
  if (icons || !(await item.innerText()).trim() || await iconOf(item).count()) {
    drawn = iconOf(item);
    assert.ok(await drawn.count(), label + ' has an icon');
    assert.ok(inside(await box(drawn, label + ' icon'), bounds), label + ' icon fits inside it');
  }
  if (painted) await assertDrawn(page, drawn, label);
}

/**
 * Every item is painted, lies inside the window and overlaps no other; an item with no text, and every item with
 * `icons`, has a painted icon inside it. `painted` also compares the screen with and without each one, and `scroll`
 * is for a list that scrolls. Every item that fails is reported.
 */
async function assertItems(page, items, rules) {
  const window = await page.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }));
  await everyOne([() => assertApart(items), () => everyOne(items, item => assertShown({ page, item, window }, rules))], check => check());
}

async function assertTooltips(page, items) {
  await everyOne(items, async item => {
    const label = await item.getAttribute('data-tooltip');
    await item.hover();
    const tip = page.getByRole('tooltip', { name: label, exact: true });
    if (await item.getAttribute('data-agent-element') === 'nav-modules') {
      // The flyout and tooltip share the pointer. The flyout can take over before the tooltip opens.
      await page.locator('.studio-modules-list').waitFor();
      if (!await tip.isVisible()) return;
    }
    const tooltip = await tip.evaluate(element => element.getBoundingClientRect().toJSON());
    assert.ok(!overlaps(await box(item, label), tooltip), label + ' tooltip clears its target');
  });
  await page.mouse.move(400, 12);
}

export async function assertRail(page, { painted = false } = {}) {
  const items = await page.locator('.studio-nav :is(.studio-nav-item, .studio-logo)').all();
  assert.ok(items.length >= 13, 'The rail contains the full set of destinations and controls');
  await everyOne([() => assertItems(page, items, { icons: true, painted }), () => assertTooltips(page, items)], check => check());
}

/** The buttons of the top menu row that are shown, over Studio's pages or over an editor. */
export async function assertMenuRow(page, { painted = false } = {}) {
  const items = await page.locator('.studio-menu-row .studio-menu-start button:visible, .studio-menu-row .studio-menu-end > :not(.studio-menu-dropped) button:visible').all();
  assert.ok(items.length >= 3, 'The menu row has its buttons');
  await assertItems(page, items, { painted });
}

/** The open Modules list: every module and the way to manage them. It scrolls in a low window. */
export async function assertModules(page, { painted = false } = {}) {
  const items = await page.locator('.studio-modules-list [role="menuitem"]').all();
  assert.ok(items.length >= 13, 'The Modules list has every module');
  await assertItems(page, items, { painted, scroll: true });
}

export async function assertComposer(page) {
  const footer = page.locator('.jini-composer-footer');
  const row = await box(footer, 'Composer footer');
  const buttons = await footer.locator('button:visible').all();
  assert.ok(buttons.length >= 4, 'Composer actions are present');
  const center = [];
  const seen = [];
  for (const button of buttons) {
    const label = await button.getAttribute('aria-label') ?? await button.innerText();
    const bounds = await box(button, label);
    assert.ok(inside(bounds, row), label + ' stays inside the footer');
    assert.ok(!seen.some(previous => overlaps(bounds, previous)), label + ' clears adjacent actions');
    center.push(bounds.y + bounds.height / 2);
    seen.push(bounds);
  }
  assert.ok(Math.max(...center) - Math.min(...center) <= 4, 'All actions share the bottom row');
}
