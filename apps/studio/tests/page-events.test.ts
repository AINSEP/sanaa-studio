import assert from 'node:assert/strict';
import test from 'node:test';
import { pageEventsPath } from '@sanaa/contracts';
import { startPageEvents } from '../src/page-events/index.js';

test('an unhandled rejection is posted to the server', async () => {
  const sent: { path: string; body: string }[] = [];
  const target = new EventTarget();
  const events = startPageEvents(target, { fetch: async (path, input) => {
    sent.push({ path: String(path), body: String(input?.body) });
    return new Response('{}');
  } });
  target.dispatchEvent(Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason: new Error('lost') }));
  await events.flush();
  assert.equal(sent[0]?.path, pageEventsPath);
  assert.match(sent[0]!.body, /"type":"error"/);
});
