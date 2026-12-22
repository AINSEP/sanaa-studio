import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { dictionaries } from '../src/i18n.js';
import { lazyView } from '../src/shared/lazy-view.js';

function render(children: ReactNode) {
  return renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en', children }));
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Value>((accept, refuse) => { resolve = accept; reject = refuse; });
  return { promise, resolve, reject };
}

test('a lazy view starts loading on render and forwards props to the loaded view', async () => {
  const module = deferred<{ default: (props: { name: string }) => ReactNode }>();
  let requests = 0;
  const View = lazyView('Assistant', () => { requests++; return module.promise; }, 'Loading Studio chat…');
  const view = createElement(View, { name: 'Studio conversation' });
  assert.equal(requests, 0);
  assert.match(render(view), /role="status">Loading Studio chat…<\/p>/);
  module.resolve({ default: ({ name }) => createElement('h1', null, name) });
  await module.promise;
  await Promise.resolve();
  assert.equal(render(view), '<h1>Studio conversation</h1>');
  assert.equal(requests, 1);
});

test('a rejected import replaces the loading status with an alert and a retry button and logs the view failure once', async context => {
  const module = deferred<never>();
  const log = context.mock.method(console, 'error', () => undefined);
  const View = lazyView('TimelineView', () => module.promise);
  const view = createElement(View);
  assert.match(render(view), /role="status">Loading page<\/p>/);
  module.reject(new Error('The chunk is unavailable'));
  await assert.rejects(module.promise, /The chunk is unavailable/);
  const html = render(view);
  assert.match(html, /role="alert"/);
  assert.match(html, /This part of Studio could not load\./);
  assert.match(html, /<button[^>]*type="button"[^>]*>Reload Studio to retry<\/button>/);
  assert.doesNotMatch(html, /role="status"/);
  assert.equal(render(view), html);
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [
    ['Studio could not load TimelineView', 'The chunk is unavailable'],
  ]);
});
