import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, useContext, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { dictionaries } from '../src/i18n.js';
import { useMediaPoll } from '../src/pages/canvas-reads.js';
import { VideoForms } from '../src/pages/VideoPage.js';
import { KeptPanel, useReadOnReturn } from '../src/shared/kept-panel.js';
import { pollWhileVisible } from '../src/shared/visible-poll.js';
import { PageActive } from '../src/shell/page-slots.js';
import { runHook } from './run-hook.js';

test('a poll rests while the window is hidden and reads as soon as it is shown', context => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  const listeners = new Set<() => void>();
  const page = { visibilityState: 'hidden' as 'hidden' | 'visible',
    addEventListener: (_type: string, listener: () => void) => { listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); } };
  let runs = 0;
  const stop = pollWhileVisible(() => { runs += 1; }, 100, page);
  context.mock.timers.tick(300);
  assert.equal(runs, 0);
  page.visibilityState = 'visible';
  for (const listener of listeners) listener();
  assert.equal(runs, 1);
  context.mock.timers.tick(100);
  assert.equal(runs, 2);
  stop();
  context.mock.timers.tick(100);
  assert.deepEqual([runs, listeners.size], [2, 0]);
});

test('the image link poll stops behind another page and catches up on return', async context => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  let onScreen = true;
  const hook = runHook(() => useMediaPoll(true), probe => createElement(PageActive, { value: onScreen }, probe));
  const show = async (value: boolean) => { onScreen = value; hook.rerender(); await hook.settle(); };
  await hook.settle();
  assert.equal(hook.current, 0);
  context.mock.timers.tick(4000);
  await hook.settle();
  assert.equal(hook.current, 1);
  await show(false);
  context.mock.timers.tick(12_000);
  await hook.settle();
  assert.equal(hook.current, 1);
  await show(true);
  assert.equal(hook.current, 2);
  hook.unmount();
});

test('an opened tab keeps its state while another is up, counts as inactive there, and counts its returns', async () => {
  let shown = false;
  let seen: { pick: string; active: boolean; returns: number } | undefined;
  let choose: (pick: string) => void = () => assert.fail('The panel is not mounted');
  function Content({ returns }: { returns: number }) {
    const [pick, setPick] = useState('first');
    choose = setPick;
    seen = { pick, active: useContext(PageActive), returns };
    return null;
  }
  const hook = runHook(() => null, () => createElement(KeptPanel, { shown, render: returns => createElement(Content, { returns }) }));
  const show = async (value: boolean) => { shown = value; hook.rerender(); await hook.settle(); };
  await hook.settle();
  assert.equal(seen, undefined);
  await show(true);
  assert.deepEqual(seen, { pick: 'first', active: true, returns: 0 });
  choose('second');
  await show(false);
  assert.deepEqual(seen, { pick: 'second', active: false, returns: 0 });
  await show(true);
  assert.deepEqual(seen, { pick: 'second', active: true, returns: 1 });
  hook.unmount();
});

test('a kept panel reads again on each return, not on its first showing', async () => {
  let returns = 0, reads = 0;
  const refresh = () => { reads += 1; };
  const hook = runHook(() => useReadOnReturn(returns, refresh));
  const visit = async (value: number) => { returns = value; hook.rerender(); await hook.settle(); };
  await hook.settle();
  assert.equal(reads, 0);
  await visit(1);
  await visit(1);
  assert.equal(reads, 1);
  await visit(2);
  assert.equal(reads, 2);
  hook.unmount();
});

test('the hidden clip forms leave the current job to the Jobs tab', () => {
  const current = { id: 'job', request: { operation: 'probe', assetId: 'clip' }, state: 'running', progress: 0.5, message: null, updatedAt: 0 };
  const model = { t: (key: string) => key, assets: [{ id: 'clip', name: 'Clip' }], current } as unknown as Parameters<typeof VideoForms>[0]['model'];
  const render = (active: boolean) => renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en',
    children: createElement(PageActive, { value: active }, createElement(VideoForms, { model })) }));
  assert.match(render(true), /video-recent/);
  assert.doesNotMatch(render(false), /video-recent/);
});
