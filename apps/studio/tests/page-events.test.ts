import assert from 'node:assert/strict';
import test from 'node:test';
import { pageEventsPath } from '@sanaa/contracts';
import { startPageEvents } from '../src/page-events/index.js';

test('page events carry only the route pattern and stop recording on dispose', async () => {
  const sent: { path: string; body: string }[] = [];
  const target = new EventTarget();
  const events = startPageEvents(target, { fetch: async (path, input) => {
    sent.push({ path: String(path), body: String(input?.body) });
    return new Response('{}');
  } });
  events.view('/canvas/:slug');
  target.dispatchEvent(Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason: new Error('private text at https://example.invalid/draft.png') }));
  await events.flush();
  assert.equal(sent[0]?.path, pageEventsPath);
  const body = sent.map(entry => entry.body).join('');
  assert.match(body, /"type":"error"/);
  assert.match(body, /"name":"\/canvas\/:slug"/);
  assert.doesNotMatch(body, /private text|example\.invalid|draft\.png/);
  events.dispose();
  await events.flush();
  const sentBefore = sent.length;
  target.dispatchEvent(Object.assign(new Event('error'), { error: new Error('after unmount') }));
  await events.flush();
  assert.equal(sent.length, sentBefore);
});
