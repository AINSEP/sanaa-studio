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

async function assertIcons(page, items) {
  const window = await page.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: innerHeight }));
  const seen = [];
  for (const item of items) {
    const label = await item.getAttribute('data-tooltip');
    const bounds = await box(item, label);
    const icon = await box(item.locator('svg, img, [class^="ri-"]').first(), label + ' icon');
    assert.ok(inside(bounds, window) && inside(icon, bounds), label + ' and its icon fit inside the window');
    assert.ok(!seen.some(previous => overlaps(bounds, previous)), label + ' does not cover another item');
    seen.push(bounds);
  }
}

async function assertTooltips(page, items) {
  for (const item of items) {
    const label = await item.getAttribute('data-tooltip');
    await item.hover();
    const tip = page.getByRole('tooltip', { name: label, exact: true });
    if (await item.getAttribute('data-agent-element') === 'nav-modules') {
      // The flyout and tooltip share the pointer. The flyout can take over before the tooltip opens.
      await page.locator('.studio-modules-list').waitFor();
      if (!await tip.isVisible()) continue;
    }
    const tooltip = await tip.evaluate(element => element.getBoundingClientRect().toJSON());
    assert.ok(!overlaps(await box(item, label), tooltip), label + ' tooltip clears its target');
  }
  await page.mouse.move(400, 12);
}

export async function assertRail(page) {
  const items = await page.locator('.studio-nav :is(.studio-nav-item, .studio-logo)').all();
  assert.ok(items.length >= 13, 'The rail contains the full set of destinations and controls');
  await assertIcons(page, items);
  await assertTooltips(page, items);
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
