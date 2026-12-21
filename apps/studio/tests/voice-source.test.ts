import assert from 'node:assert/strict';
import test from 'node:test';
import { useVoiceSource } from '../src/shared/voice-source.js';
import { runHook } from './run-hook.js';

const server = (available: boolean) => ({ request: async () => Response.json({ available }) });

test('the old microphone source goes away as soon as it is replaced', async context => {
  const media = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => undefined } });
  Object.assign(globalThis, { AudioContext: class {} });
  context.after(() => {
    if (!media) Reflect.deleteProperty(navigator, 'mediaDevices');
    Reflect.deleteProperty(globalThis, 'AudioContext');
  });
  let api = server(true);
  const hook = runHook(() => useVoiceSource(api, 'Invalid transcript'));
  await hook.settle();
  assert.ok(hook.current);
  api = server(false);
  hook.rerender();
  await hook.settle();
  assert.equal(hook.current, undefined);
  hook.unmount();
});
