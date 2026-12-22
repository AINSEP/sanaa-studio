import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { z } from 'zod';
import { createApi } from '../src/shared/api.js';
import { useReadState } from '../src/shared/hooks.js';
import { ReadError } from '../src/shared/read-error.js';
import { runHook } from './run-hook.js';

const schema = z.string();

test('a failed refresh keeps the last answer, says why, and can be asked again', async () => {
  let reply: unknown = { ok: true, value: 'first' };
  const api = createApi(async () => Response.json(reply));
  let stamp = 0;
  const hook = runHook(() => useReadState({ api, id: 'asset.list', args: '{}', schema, stamp }));
  assert.equal(hook.current.loading, true);
  await hook.settle();
  assert.equal(hook.current.value, 'first');
  reply = { ok: false, code: 'incident', message: 'Disk is full.' };
  stamp = 1;
  hook.rerender();
  await hook.settle();
  assert.deepEqual([hook.current.value, hook.current.error, hook.current.loading], ['first', 'Disk is full.', false]);
  reply = { ok: true, value: 'second' };
  hook.current.retry();
  await hook.settle();
  assert.deepEqual([hook.current.value, hook.current.error], ['second', undefined]);
  hook.unmount();
});

test('a failed read shows the server message and a Try again button', () => {
  const html = renderToStaticMarkup(createElement(ReadError, {
    reads: [{ error: 'Disk is full.', retry: () => undefined }], useTHook: () => (key: string) => key,
  }));
  assert.match(html, /Disk is full\./);
  assert.match(html, /Try again/);
});
