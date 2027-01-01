import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import type { Job } from '@sanaa/contracts';
import { deferred } from '../../../development/test-support/deferred.js';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProjectPanel } from '../src/pages/ProjectPanel.js';
import { useProjects } from '../src/pages/project-model.js';
import { useProxy, proxyChoice } from '../src/pages/project-proxy.js';
import { ProjectPreview, usePlayheadClamp, usePauseOffScreen } from '../src/pages/ProjectPreview.js';
import { PageActive } from '../src/shell/page-slots.js';
import { createApi } from '../src/shared/api.js';
import { useTools } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

function proxy(assetId: string): Job {
  return { id: crypto.randomUUID(), request: { operation: 'proxy', assetId }, updatedAt: 1, state: 'succeeded',
    progress: 1, message: null, result: { previewId: crypto.randomUUID() } };
}

test('a slow cache check cannot replace another clip and an expired preview can be regenerated', async () => {
  const a = crypto.randomUUID(), b = crypto.randomUUID();
  const jobs = [proxy(a), proxy(b)];
  const slow = deferred<Response>();
  const checks: RequestInit[] = [];
  const api = createApi(async (_, init) => {
    checks.push(init ?? {});
    if (checks.length === 1) return slow.promise;
    return new Response(null, { status: checks.length === 2 ? 200 : 404 });
  });
  let assetId = a, stamp = 0;
  const hook = runHook(() => useProxy({ session: { ...useTools(api), stamp }, jobs, assetId }));
  try {
    assetId = b;
    hook.rerender();
    await hook.settle();
    assert.ok(checks[0]?.signal?.aborted);
    slow.resolve(new Response());
    await hook.settle();
    assert.equal(hook.current.url, '/api/video-previews/' + jobs[1]?.result?.previewId);
    stamp++;
    hook.rerender();
    await hook.settle();
    assert.equal(hook.current.url, undefined);
    assert.equal(hook.current.pending, false);
  } finally { hook.unmount(); await hook.settle(); }
  assert.ok(checks.at(-1)?.signal?.aborted);
});

test('cancelled generation leaves no player or pending job', async () => {
  const assetId = crypto.randomUUID();
  const cancelled = { ...proxy(assetId), state: 'cancelled', result: null };
  const api = createApi(async () => Response.json({ ok: true, value: cancelled }));
  const hook = runHook(() => useProxy({ session: useTools(api), jobs: [], assetId }));
  try {
    await hook.current.generate();
    await hook.settle();
    assert.equal(hook.current.current?.state, 'cancelled');
    assert.equal(hook.current.url, undefined);
    assert.equal(hook.current.pending, false);
    assert.equal(hook.current.queueing, false);
  } finally { hook.unmount(); await hook.settle(); }
});

test('timeline seeks pause and clamp to the source range, leaving the page pauses playback', () => {
  let pauses = 0, visible = true, atMs = 800;
  const video = { current: { currentTime: 1, pause() { pauses++; } } as HTMLVideoElement };
  const seeks: number[] = [];
  const seek = (ms: number) => { seeks.push(ms); };
  const setPosition = () => undefined;
  const hook = runHook(() => {
    usePlayheadClamp({ atMs, limit: 3000, range: { start: 1000, end: 3000 }, video, seek, setPosition });
    usePauseOffScreen(video);
  }, child => createElement(PageActive.Provider, { value: visible }, child));
  try {
    assert.equal(pauses, 1);
    atMs = 4500;
    hook.rerender();
    assert.deepEqual(seeks, [3000]);
    assert.equal(pauses, 2);
    visible = false;
    hook.rerender();
    assert.equal(pauses, 3);
  } finally { hook.unmount(); }
});

test('the selected asset owns the proxy even with a live job from the previous clip', () => {
  const asset = crypto.randomUUID(), previous = proxy(crypto.randomUUID());
  const chosen = proxy(asset);
  assert.deepEqual(proxyChoice([previous, chosen], asset, previous), { id: chosen.id, saved: chosen });
  const cancelled = { ...chosen, state: 'cancelled' as const, updatedAt: 2, result: null };
  assert.equal(proxyChoice([cancelled], asset, chosen).saved?.state, 'cancelled');
});

test('the panel and preview render from injected hooks without a running server', () => {
  const api = createApi(async () => { throw new Error('offline'); });
  const hook = runHook(() => {
    const session = useTools(api);
    return { session, model: useProjects(session, () => undefined) };
  });
  try {
    const { session, model } = hook.current;
    const context = { session, jobs: [], showJob() {} };
    const html = renderToStaticMarkup(createElement(ProjectPanel, { ...context,
      useProject: () => ({ ...model, list: [{ id: 'a', name: 'First cut', revision: 1 }] }),
    }));
    assert.match(html, /First cut/);
    const range = { start: { value: 0, rate: 30 }, duration: { value: 60, rate: 30 } };
    const preview = renderToStaticMarkup(createElement(ProjectPreview, { ...context, assetId: 'a',
      item: { kind: 'gap', name: '', markers: [], metadata: {}, range },
      usePreview: () => ({ url: '/clip.mp4', current: undefined, monitoring: undefined, pending: false, queueing: false, generate: async () => {} }),
    }));
    assert.match(preview, /src="\/clip.mp4"/);
  } finally { hook.unmount(); }
});
