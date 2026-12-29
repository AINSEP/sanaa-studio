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

test('React render timings use the existing diagnostics batch', async () => {
  const sent: string[] = [];
  const events = startPageEvents(new EventTarget(), { fetch: async (_path, input) => {
    sent.push(String(input?.body));
    return new Response('{}');
  } });
  try {
    events.render('studio', 'mount', 5, 8, 0, 5);
    events.render('/canvas/:slug', 'update', 2, 4, 10, 12);
    await events.flush();
    const renders = sent.flatMap(body => JSON.parse(body)).filter(event => event.input?.kind === 'react.render');
    assert.deepEqual(renders.map(event => [event.input.name, event.outcome.outcome, event.timing.durationMs]), [
      ['studio', 'mount', 5],
      ['/canvas/:slug', 'update', 2],
    ]);
  } finally { events.dispose(); await events.flush(); }
});
