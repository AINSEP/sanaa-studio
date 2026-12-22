import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('base control rules add no specificity, so component classes can override them', () => {
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const scope = ':where(.page, .flyout, .chat-approval) ';
  const base = css.split('\n').filter(line => line.startsWith(scope) && !line.startsWith(scope + 'button.button-'));
  assert.equal(base.length, 5);
  for (const rule of base) assert.ok(rule.startsWith(scope + ':where('), rule);
});
