import assert from 'node:assert/strict';
import test from 'node:test';
import { wornAccent } from '../src/themes/worn-accent.js';

test('the worn accent is the highlight token as written, and only in the #rrggbb form', t => {
  const root = {};
  let token = '';
  Object.assign(globalThis, { document: { documentElement: root }, getComputedStyle: (element: unknown) => ({
    getPropertyValue: (name: string) => element === root && name === '--highlight' ? token : 'wrong property',
  }) });
  t.after(() => { for (const name of ['document', 'getComputedStyle']) Reflect.deleteProperty(globalThis, name); });
  for (const [written, accent] of Object.entries({
    ' #a1B2c3 ': '#a1B2c3', '#abc': undefined, '#a1b2c3ff': undefined, 'oklch(0.7 0.1 200)': undefined, '': undefined,
  })) {
    token = written;
    assert.equal(wornAccent(), accent, written);
  }
});
