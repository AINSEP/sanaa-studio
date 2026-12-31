import { readAssetPage, type AssetProblem } from '../shared/library-reads.js';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT } from '@jini-ai/ui';
import { craftFinalStates, craftJob, id, type Asset, type MediaKind, type ModuleViewHost } from '@sanaa/contracts';
import { useFollowJob } from '../shared/job-follower.js';
import { SelectEntity } from '../shared/controls.js';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';

export type CraftAssetList = Asset[] & { incomplete?: true; problem?: AssetProblem };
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
  useEffect(() => {
    const stop = new AbortController();
    void loadAssets({ ...query, signal: stop.signal }).then(items => {
      if (!stop.signal.aborted) setValue(items);
    });
    return () => stop.abort();
  }, [query]);
  return value;
}

async function loadAssets({ read, signal, accepts, kind }: { read: ModuleViewHost['read']; signal: AbortSignal; accepts(asset: Asset): boolean; kind?: MediaKind }): Promise<CraftAssetList> {
  const assets: CraftAssetList = [];
  const cursors = new Set<string>();
  let after: string | undefined;
  do {
    const page = await readAssetPage(read, kind, after);
    if (signal.aborted) break;
    if ('problem' in page || (page.next && cursors.has(page.next))) {
      if ('problem' in page) assets.problem = page.problem;
      assets.incomplete = true;
      break;
    }
    assets.push(...page.items.filter(accepts));
    after = page.next;
    if (after) cursors.add(after);
  } while (after);
  return assets;
}

export function CraftAssets({ assets }: { assets?: CraftAssetList }) {
  const t = useT();
  if (!assets) return <p>{t('Loading Library assets…')}</p>;
  if (!assets.length && !assets.incomplete) return <p>{t('Import a supported file into the Library to use it here.')}</p>;
  return <>
    {assets.incomplete && <p role="alert">{t('Studio could not read the complete Library list.')}</p>}
    {assets.length > 0 && <SelectEntity name="assetId" label="Library asset" values={assets}/>}
  </>;
}

export function CraftWorkspace({ title, job, children }: { title: string; job?: WorkspaceJob; children: ReactNode }) {
  return <WorkspaceFrame><section className="page">
    <PageHeader title={title}/>
    {children}
    {job && <CraftJobStatus job={job}/>}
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
