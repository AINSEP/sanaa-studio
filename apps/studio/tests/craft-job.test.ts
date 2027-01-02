import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { exampleId, type CraftJob, type ModuleViewHost } from '@sanaa/contracts';
import { CraftJobLine, CraftJobStatus } from '../src/pages/craft-controls.js';
import { useCraftJob } from '../src/pages/craft-job.js';
import { CraftLibraryProblem, CraftWorkspace, type CraftAssetList } from '../src/pages/craft-workspace.js';
import { CraftJobStatus as PanelJobStatus } from '../src/pages/CraftPageControls.js';
import { runHook } from './run-hook.js';

const otherId = exampleId.replace(/.$/, '9');
const t = (key: string) => key;
const done = { id: exampleId, assetId: exampleId, operation: 'light.apply', state: 'succeeded', progress: 1, resultAssetIds: [], notices: [],
  message: null, errorId: null, updatedAt: 2 } satisfies CraftJob;
const failed = { ...done, state: 'failed' } satisfies CraftJob;
const follow: ModuleViewHost['followJob'] = () => () => undefined;
const host: ModuleViewHost = { t, read: async () => undefined, invoke: async () => undefined, followJob: follow };
const html = (children: ReactNode) => renderToStaticMarkup(createElement(I18nProvider, { dictionaries: { en: {} }, initialLocale: 'en', children }));

/** Every place a Craft page reports its job, in that page's own look. */
const places: Readonly<Record<string, (job: CraftJob) => ReactNode>> = {
  'LightCraft and PdfCraft': job => createElement(CraftJobLine, { model: { job, monitoring: undefined }, t }),
  'DeckCraft and EffectCraft': job => createElement(CraftJobStatus, { job, monitoring: undefined, host, cancel: () => undefined }),
  'SoundCraft and TextureCraft': job => createElement(PanelJobStatus, { model: { busy: false, job, monitoring: undefined }, t }),
  'VectorCraft and MaterialCraft': job => createElement(CraftWorkspace, { title: 'Title', job, monitoring: undefined, children: null }),
};
for (const [place, render] of Object.entries(places)) {
  test(place + ' say how the job ended, with its reason, reference and notices', () => {
    const text = (job: CraftJob) => html(render(job));
    const saved = text({ ...done, notices: ['Location data was kept.'] });
    assert.match(saved, /Saved to Library\./);
    assert.match(saved, /Location data was kept\./);
    const broken = text({ ...failed, message: 'The photo is damaged.', errorId: 'ref-1', notices: ['Nothing was saved.'] });
    assert.match(broken, /The photo is damaged\.[^]*ref-1/);
    assert.match(broken, /Nothing was saved\./);
    assert.match(text(failed), /Edit failed/);
    assert.match(text({ ...done, state: 'cancelled' }), /Edit cancelled/);
    for (const state of ['failed', 'cancelled'] as const) assert.doesNotMatch(text({ ...done, state }), /Saved to Library/, state);
  });
}

test('a failed Library read shows the reason, and an empty Library shows none', () => {
  const list = (extra: Partial<CraftAssetList>) => Object.assign([] as CraftAssetList, extra);
  const problem = html(createElement(CraftLibraryProblem, { t, assets: list({ incomplete: true, problem: { code: 'disconnected', message: 'Studio could not reach the local server.' } }) }));
  assert.match(problem, /Studio could not read the Library\.[^]*could not reach the local server/);
  assert.equal(html(createElement(CraftLibraryProblem, { t, assets: list({}) })), '');
});

test('the shared job follows a started job, and its revision changes only when one saves', async t => {
  let report: ((job: unknown) => void) | undefined;
  const followJob: ModuleViewHost['followJob'] = (_tool, _job, onUpdate) => { report = onUpdate; return () => { report = undefined; }; };
  const hook = runHook(() => useCraftJob({ followJob }, 'light.job.get'));
  t.after(() => hook.unmount());
  const job = () => hook.current.job;
  const start = async (reply: unknown) => { await hook.current.start(async () => reply); await hook.settle(); };
  await start({ ...done, state: 'queued', updatedAt: 1 });
  assert.equal(hook.current.busy, true);
  report?.(done);
  await hook.settle();
  assert.deepEqual([hook.current.job?.state, hook.current.busy, hook.current.revision], ['succeeded', false, exampleId]);
  await start(undefined);
  assert.equal(job(), undefined, 'A refused start does not leave the last result up as its own.');
  await start({ ...failed, id: otherId });
  assert.deepEqual([job()?.state, hook.current.revision], ['failed', exampleId]);
});

test('a refused start keeps the job that still runs, and a late update never reopens an ended one', async t => {
  let report: ((job: unknown) => void) | undefined;
  const followJob: ModuleViewHost['followJob'] = (_tool, _job, onUpdate) => { report = onUpdate; return () => undefined; };
  const hook = runHook(() => useCraftJob({ followJob }, 'film.job.get'));
  t.after(() => hook.unmount());
  await hook.current.start(async () => ({ ...done, assetId: null, state: 'running', updatedAt: 1 }));
  await hook.current.start(async () => undefined);
  await hook.settle();
  assert.equal(hook.current.job?.state, 'running');
  report?.({ ...done, state: 'cancelled' });
  report?.({ ...done, state: 'running', updatedAt: 1 });
  await hook.settle();
  assert.equal(hook.current.job?.state, 'cancelled');
});
