import { readAssetPage, type AssetProblem } from '../shared/library-reads.js';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LoadFailureNotice, useT } from '@jini-ai/ui';
import { monitoringNotice, type Asset, type MediaKind, type ModuleViewHost } from '@sanaa/contracts';
import { LibraryProblem } from '../shared/library-problem.js';
import { SelectEntity } from '../shared/controls.js';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { jobRunning, outcomeText, type CraftJobModel, type CraftJobView } from './craft-job.js';

export type CraftAssetList = Asset[] & { incomplete?: true; problem?: AssetProblem; retry?(): Promise<void> };

export function useCraftAssets(read: ModuleViewHost['read'], revision: string | undefined, { accepts, kind }: { accepts(asset: Asset): boolean; kind?: MediaKind }): CraftAssetList | undefined {
  const [value, setValue] = useState<CraftAssetList>();
  const query = useMemo(() => ({ read, revision, accepts, kind }), [read, revision, accepts, kind]);
  const latest = useRef<AbortController>(undefined);
  const load = useCallback(async () => {
    latest.current?.abort();
    const stop = latest.current = new AbortController();
    const items = await loadAssets({ ...query, signal: stop.signal });
    if (!stop.signal.aborted) setValue(current => items.incomplete ? Object.assign(longer(items, current), { retry: load }) : items);
  }, [query]);
  useEffect(() => {
    void load();
    return () => latest.current?.abort();
  }, [load]);
  return value;
}

/** A retry that stops sooner than the last read keeps the files already listed. */
function longer(items: CraftAssetList, current: CraftAssetList | undefined): CraftAssetList {
  if (!current || current.length <= items.length) return items;
  return Object.assign([...current], { incomplete: true as const, problem: items.problem });
}

async function loadAssets({ read, signal, accepts, kind }: { read: ModuleViewHost['read']; signal: AbortSignal; accepts(asset: Asset): boolean; kind?: MediaKind }): Promise<CraftAssetList> {
  const assets: CraftAssetList = [];
  const cursors = new Set<string>();
  let after: string | undefined;
  do {
    const page = await readAssetPage(read, kind, after);
    if (signal.aborted) break;
    if ('problem' in page || (page.next && cursors.has(page.next))) {
      markIncomplete(assets, page);
      break;
    }
    assets.push(...page.items.filter(accepts));
    after = page.next;
    if (after) cursors.add(after);
  } while (after);
  return assets;
}

/** A failed read says why; a repeated cursor only leaves the list short. */
function markIncomplete(assets: CraftAssetList, page: Awaited<ReturnType<typeof readAssetPage>>) {
  if ('problem' in page) assets.problem = page.problem;
  assets.incomplete = true;
}

/** Shown above a picker whose Library read failed or stopped early, so the list never looks complete or empty. */
export function CraftLibraryProblem({ assets, t }: { assets?: CraftAssetList; t: ModuleViewHost['t'] }) {
  return assets?.incomplete && <LibraryProblem t={t} read={{ ...assets.problem, state: assets.length ? 'incomplete' : 'failed' }} retry={() => assets.retry?.()}/>;
}

export function CraftAssets({ assets }: { assets?: CraftAssetList }) {
  const t = useT();
  if (!assets) return <p>{t('Loading Library assets…')}</p>;
  if (!assets.length && !assets.incomplete) return <p>{t('Import a supported file into the Library to use it here.')}</p>;
  return <>
    <CraftLibraryProblem assets={assets} t={t}/>
    {assets.length > 0 && <SelectEntity name="assetId" label="Library asset" values={assets}/>}
  </>;
}

export function CraftWorkspace({ title, job, monitoring, children }: {
  title: string; job?: CraftJobView; monitoring: CraftJobModel['monitoring']; children: ReactNode;
}) {
  const t = useT();
  return <WorkspaceFrame><section className="page">
    <PageHeader title={title}/>
    {children}
    {job && <CraftJobStatus job={job}/>}
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
  </section></WorkspaceFrame>;
}

function CraftJobStatus({ job }: { job: CraftJobView }) {
  const t = useT();
  const notices = job.notices.map(notice => <p key={notice}>{t(notice)}</p>);
  if (job.state === 'succeeded') return <div role="status">
    <p>{outcomeText(job, t)}</p>
    {notices}
  </div>;
  if (!jobRunning(job)) return <>
    <p role="alert">{outcomeText(job, t)}{job.errorId && ' (' + job.errorId + ')'}</p>
    {notices}
  </>;
  return <div role="status">
    <p>{t('Working…')}</p>
    <progress max={1} value={job.progress ?? undefined} aria-label={t('Engine progress')}/>
  </div>;
}
