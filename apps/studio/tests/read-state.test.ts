import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred } from '../../../development/test-support/deferred.js';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { z } from 'zod';
import { createApi } from '../src/shared/api.js';
import { ReadFailure, useReadState } from '../src/shared/hooks.js';
import { ReadError } from '../src/shared/read-error.js';
import { runHook } from './run-hook.js';

const schema: z.ZodType<string> = z.string();
const ok = (value: string) => ({ ok: true, value });
const refused = { ok: false, code: 'incident', message: 'Disk is full.' };

function reader(enabled = true) {
  const request = { schema, args: '{}', stamp: 0, enabled, reply: ok('first') as unknown, calls: 0 };
  const api = createApi(async () => { request.calls++; return Response.json(request.reply); });
  const hook = runHook(() => useReadState({ api, id: 'asset.list', ...request }));
  const change = async (next: Partial<typeof request>) => { Object.assign(request, next); hook.rerender(); await hook.settle(); };
  const seen = () => [hook.current.value, hook.current.error?.message, hook.current.loading];
  return { request, hook, change, seen };
}

test('a first load that fails says why, and retry reads again', async () => {
  const { hook, seen, request } = reader();
  request.reply = refused;
  await hook.settle();
  assert.deepEqual(seen(), [undefined, 'Disk is full.', false]);
  assert.ok(hook.current.error instanceof ReadFailure);
  request.reply = ok('second');
  hook.current.retry();
  await hook.settle();
  assert.deepEqual(seen(), ['second', undefined, false]);
  hook.unmount();
});

test('a refresh that fails keeps the last answer and shows the reason', async () => {
  const { hook, change, seen } = reader();
  await hook.settle();
  await change({ stamp: 1, reply: refused });
  assert.deepEqual(seen(), ['first', 'Disk is full.', false]);
  await change({ stamp: 2, reply: ok('second') });
  assert.deepEqual(seen(), ['second', undefined, false]);
  hook.unmount();
});

test('new arguments show no old answer', async () => {
  const { hook, change, seen } = reader();
  await hook.settle();
  await change({ args: '{"id":1}', reply: refused });
  assert.deepEqual(seen(), [undefined, 'Disk is full.', false]);
  hook.unmount();
});

test('cached replies are parsed again when the reader changes its schema', async () => {
  const { hook, change, seen, request } = reader();
  try {
    await hook.settle();
    assert.deepEqual(seen(), ['first', undefined, false]);
    await change({ schema: schema.transform(value => value.toUpperCase()) });
    assert.deepEqual([...seen(), request.calls], ['FIRST', undefined, false, 1]);
  } finally {
    hook.unmount();
  }
});

test('a disabled read asks nothing and says nothing', async () => {
  const { hook, seen, request } = reader(false);
  await hook.settle();
  assert.deepEqual([...seen(), request.calls], [undefined, undefined, false, 0]);
  hook.unmount();
});

test('a failed load shows plain words, the reason and a Try again button', () => {
  const html = renderToStaticMarkup(createElement(ReadError, {
    reads: [{ error: new ReadFailure('Disk is full.'), retry: () => undefined }], useTHook: () => (key: string) => key,
  }));
  assert.match(html, /role="alert"[^>]*>.*Studio could not load this\..*Disk is full\./);
  assert.match(html, /jini-load-failure--inline/);
  assert.match(html, /Try again/);
});

test('the notice retries every failed read and leaves a successful read alone', t => {
  const failed = t.mock.fn();
  const anotherFailure = t.mock.fn();
  const succeeded = t.mock.fn();
  const notice = ReadError({
    reads: [{ error: new Error('No connection'), retry: failed },
      { retry: succeeded }, { error: new ReadFailure('Disk is full.'), retry: anotherFailure }],
    useTHook: () => key => key,
  });
  assert.ok(notice);
  assert.equal(notice.props.detail, 'Studio could not reach the local server.');
  notice.props.onRetry();
  assert.deepEqual([failed.mock.callCount(), anotherFailure.mock.callCount(), succeeded.mock.callCount()], [1, 1, 0]);
});

test('a late first read cannot overwrite a refresh after an edit', async context => {
  const first = deferred<Response>();
  let calls = 0;
  const api = createApi(async () => ++calls === 1 ? first.promise : Response.json(ok('edited')));
  let stamp = 0;
  const hook = runHook(() => useReadState({ api, id: 'asset.list', args: '{}', schema, stamp }));
  context.after(() => hook.unmount());
  await hook.settle();
  assert.equal(calls, 1);
  stamp++;
  hook.rerender();
  await hook.settle();
  assert.equal(hook.current.value, 'edited');
  first.resolve(Response.json(ok('old')));
  await hook.settle();
  assert.equal(hook.current.value, 'edited');
});
