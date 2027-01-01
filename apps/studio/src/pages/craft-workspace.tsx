import { readAssetPage, type AssetProblem } from '../shared/library-reads.js';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LoadFailureNotice, useT } from '@jini-ai/ui';
import { craftFinalStates, craftJob, id, monitoringNotice, type Asset, type MediaKind, type ModuleViewHost } from '@sanaa/contracts';
import { useFollowJob } from '../shared/job-follower.js';
import { LibraryProblem } from '../shared/library-problem.js';
import { SelectEntity } from '../shared/controls.js';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';

export type CraftAssetList = Asset[] & { incomplete?: true; problem?: AssetProblem; retry?(): Promise<void> };
const jobSchema = craftJob.extend({ assetId: id.nullable() }).loose();
type WorkspaceJob = NonNullable<ReturnType<typeof jobSchema.safeParse>['data']>;

export function useCraftWorkspace(host: ModuleViewHost, tool: string) {
  const [job, setJob] = useState<WorkspaceJob>();
  const [submitting, setSubmitting] = useState(false);
  const active = job !== undefined && !craftFinalStates.includes(job.state);
  const monitoring = useFollowJob({ follow: host.followJob, tool, id: active ? job.id : undefined, seed: job, onUpdate: value => {
    const next = jobSchema.safeParse(value).data;
    if (next) setJob(current => current?.id === next.id ? next : current);
  } });
  return {
    monitoring, job, busy: submitting || active,
    async run(action: () => Promise<unknown>) {
      setSubmitting(true);
      setJob(undefined);
      try { setJob(jobSchema.safeParse(await action()).data); }
      finally { setSubmitting(false); }
    },
  };
}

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

export function CraftAssets({ assets }: { assets?: CraftAssetList }) {
  const t = useT();
  if (!assets) return <p>{t('Loading Library assets…')}</p>;
  if (!assets.length && !assets.incomplete) return <p>{t('Import a supported file into the Library to use it here.')}</p>;
  return <>
    {assets.incomplete && <LibraryProblem t={t} read={{ ...assets.problem, state: assets.length ? 'incomplete' : 'failed' }} retry={() => assets.retry?.()}/>}
    {assets.length > 0 && <SelectEntity name="assetId" label="Library asset" values={assets}/>}
  </>;
}

export function CraftWorkspace({ title, job, monitoring, children }: {
  title: string; job?: WorkspaceJob; monitoring: ReturnType<typeof useFollowJob>; children: ReactNode;
}) {
  const t = useT();
  return <WorkspaceFrame><section className="page">
    <PageHeader title={title}/>
    {children}
    {job && <CraftJobStatus job={job}/>}
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
  </section></WorkspaceFrame>;
}

function CraftJobStatus({ job }: { job: WorkspaceJob }) {
  const t = useT();
  if (job.state === 'failed' || job.state === 'cancelled') return <p role="alert">{job.message}{job.errorId && ' (' + job.errorId + ')'}</p>;
  if (job.state === 'succeeded') return <div role="status">
    <p>{t('Saved to Library.')}</p>
    {job.notices.map(notice => <p key={notice}>{notice}</p>)}
  </div>;
  return <div role="status">
    <p>{t('Working…')}</p>
    <progress max={1} value={job.progress ?? undefined} aria-label={t('Engine progress')}/>
  </div>;
}
