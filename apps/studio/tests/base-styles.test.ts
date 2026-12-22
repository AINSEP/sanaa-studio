import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('base control rules add no specificity, so component classes can override them', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const block = css.split('/* base controls */')[1]?.split('/* end base controls */')[0] ?? '';
  const selectors = [...block.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap(rule => rule[1]!.trim().split(/,\n/));
  assert.equal(selectors.length, 7);
  for (const selector of selectors) assert.match(selector.trim(), /^:where\(.*\)$/, selector);
});
