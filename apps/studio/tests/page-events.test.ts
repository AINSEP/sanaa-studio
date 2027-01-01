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
  events.view('/canvas/:slug').ready();
  target.dispatchEvent(Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason: new Error('private text at https://example.invalid/draft.png') }));
  const error = new TypeError('Failed to fetch');
  error.stack = 'TypeError: Failed to fetch\n    at load (file:///fixture/private-folder/draft.js:42:7)';
  target.dispatchEvent(Object.assign(new Event('error'), { error }));
  target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new RangeError('Maximum call stack size exceeded') }));
  await events.flush();
  assert.equal(sent[0]?.path, pageEventsPath);
  const body = sent.map(entry => entry.body).join('');
  assert.match(body, /"type":"error"/);
  assert.match(body, /"name":"\/canvas\/:slug"/);
  assert.doesNotMatch(body, /private text|example\.invalid|draft\.png/);
  assert.match(body, /Failed to fetch/);
  assert.match(body, /Maximum call stack size exceeded/);
  assert.match(body, /:42:7/);
  assert.doesNotMatch(body, /private-folder|draft\.js/);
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

test('a catalog view waits for readiness and includes time before mount', async () => {
  const sent: string[] = [];
  const events = startPageEvents(new EventTarget(), { fetch: async (_path, input) => {
    sent.push(String(input?.body));
    return new Response('{}');
  } });
  try {
    const view = events.view('/modules/lightcraft/develop', performance.now() - 75);
    await events.flush();
    const views = () => sent.flatMap(body => JSON.parse(body)).filter(event => event.input?.kind === 'view');
    assert.equal(views().length, 0);
    view.ready();
    await events.flush();
    assert.equal(views()[0].input.name, '/modules/lightcraft/develop');
    assert.ok(views()[0].timing.durationMs >= 75);
  } finally { events.dispose(); }
});

test('a browser script error retains its diagnostic and build coordinates without the address', async () => {
  const target = Object.assign(new EventTarget(), { location: { origin: 'https://studio.invalid' } });
  const sent: string[] = [];
  const events = startPageEvents(target, { fetch: async (_url, input) => {
    sent.push(String(input?.body));
    return new Response('{}');
  } });
  try {
    target.dispatchEvent(Object.assign(new Event('error'), {
      message: 'Uncaught TypeError: Invalid array length',
      filename: 'https://studio.invalid/assets/CanvasPage-90d2acc3.js?private', lineno: 29, colno: 6,
    }));
    await events.flush();
    const body = sent.join('');
    assert.match(body, /Invalid array length/);
    assert.match(body, /CanvasPage-90d2acc3.js:29:6/);
    assert.doesNotMatch(body, /studio.invalid|private/);
  } finally { events.dispose(); }
});
