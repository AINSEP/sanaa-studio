import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyingSettings } from '../src/adapters/effectcraft/settings.js';

const blur = { id: 'ec.blur.gaussian', name: 'Gaussian Blur', params: [
  { id: 'blurriness', name: 'Blurriness', type: 'scalar', min: 0, max: 30000 },
  { id: 'dimensions', name: 'Dimensions', type: 'enum', options: [{ value: 0, label: 'Both' }, { value: 1, label: 'Horizontal' }] },
] };

function engine() {
  const calls: unknown[] = [];
  const commands = applyingSettings({
    redact: text => text,
    command: async step => { calls.push(step); return JSON.stringify([blur]); },
    tool: async (name, args) => { calls.push({ name, args }); return 'applied'; },
  });
  const apply = (settings: Record<string, unknown>, effect = 'Gaussian Blur') =>
    commands.command({ command: 'effect.apply', params: { effect, layers: ['#1', '#2'], settings } });
  return { calls, commands, apply };
}

test('effect.apply with settings sets them on every named layer through add_effect', async () => {
  const { calls, apply } = engine();
  assert.equal(await apply({ blurriness: 20 }), 'applied');
  assert.deepEqual(calls.slice(1), ['#1', '#2'].map(layer => ({ name: 'add_effect', args: { layer, effect: 'Gaussian Blur', values: { blurriness: 20 } } })));
});

test('a setting the engine does not have, or a value outside its range, is refused with what is allowed', async () => {
  const { calls, apply } = engine();
  await assert.rejects(apply({ radius: 20 }), /no setting "radius".*blurriness \(scalar from 0 to 30000\)/);
  await assert.rejects(apply({ blurriness: 40000 }), /cannot use 40000 for blurriness/);
  await assert.rejects(apply({ dimensions: 7 }), /0 = Both, 1 = Horizontal/);
  await assert.rejects(apply({ blurriness: 1 }, 'Gaussian'), /No effect is called "Gaussian"/);
  assert.ok(calls.every(call => (call as { command?: string }).command === 'effect.list'));
});

test('other steps, and effect.apply without settings, stay plain engine commands', async () => {
  const { calls, commands } = engine();
  const step = { command: 'effect.apply', params: { effect: 'Glow' } };
  await commands.command(step);
  assert.deepEqual(calls, [step]);
});
