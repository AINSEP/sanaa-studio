import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

test('base control rules add no specificity, so component classes can override them', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const block = css.split('/* base controls */')[1]?.split('/* end base controls */')[0] ?? '';
  const selectors = [...block.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap(rule => rule[1]!.trim().split(/,\n/));
  assert.equal(selectors.length, 7);
  for (const selector of selectors) assert.match(selector.trim(), /^:where\(.*\)$/, selector);
});

test('the scroll bar colour is set once for all of Studio; only the timeline library keeps its own bars', () => {
  const source = new URL('../src/', import.meta.url);
  const rules = readdirSync(source, { recursive: true, encoding: 'utf8' })
    .filter(name => name.endsWith('.css'))
    .flatMap(name => [...readFileSync(new URL(name.replaceAll('\\', '/'), source), 'utf8')
      .matchAll(/scrollbar-color:\s*([^;}]+)/g)]
      .map(rule => `${name.replaceAll('\\', '/')} ${rule[1]!.trim()}`));
  assert.deepEqual(rules.sort(), [
    'pages/timeline/adapters/xzdarcy/styles.css auto',
    'styles.css var(--border-strong) transparent',
  ]);
});
