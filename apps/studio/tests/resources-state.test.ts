import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { ResourcesProvider, useResources } from '../src/shared/resources-state.js';
import type { StudioApi } from '../src/shared/api.js';
import { runHook } from './run-hook.js';

type Context = { mock: { timers: { enable(options: { apis: ['setTimeout'] }): void; tick(ms: number): void } }; };

function fakeWindow(context: Context) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const none = () => undefined;
  Object.assign(globalThis, { window: { HTMLIFrameElement: class {}, document: { hidden: false, addEventListener: none, removeEventListener: none },
    setTimeout: (run: () => void, delay: number) => setTimeout(run, delay), clearTimeout: (id: NodeJS.Timeout) => clearTimeout(id) } });
}

async function pausedResources(context: Context) {
  fakeWindow(context);
  let requests = 0;
  const api = { invoke: async () => { requests++; throw new TypeError('Network reset'); } } as unknown as StudioApi;
  const hook = runHook(useResources, probe => createElement(ResourcesProvider, { api, children: probe as ReactNode }));
  const minute = async () => { context.mock.timers.tick(60_000); await hook.settle(); };
  await hook.settle();
  for (let i = 0; i < 3; i++) await minute();
  assert.equal(requests, 2, 'two failures pause the poll');
  return { hook, minute, requests: () => requests };
}

test('showing the readings restarts a paused poll and keeps it going through more failures', async context => {
  const { hook, minute, requests } = await pausedResources(context);
  const release = hook.current.watch();
  await hook.settle();
  assert.equal(requests(), 3);
  await minute();
  await minute();
  assert.equal(requests(), 5);
  release();
  await minute();
  await minute();
  await minute();
  assert.equal(requests(), 6, 'it pauses again once nothing shows the readings');
  hook.unmount();
});
