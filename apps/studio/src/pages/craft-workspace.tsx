import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { useT } from '@jini-ai/ui';
import { asset, craftFinalStates, craftJob, id, type Asset, type ModuleViewHost } from '@sanaa/contracts';
import { listResponse, SelectEntity } from '../shared/controls.js';
import { WorkspaceFrame } from '../shared/page-chrome.js';

const libraryPage = listResponse(asset);
const jobSchema = craftJob.extend({ assetId: id.nullable() }).loose();
type WorkspaceJob = NonNullable<ReturnType<typeof jobSchema.safeParse>['data']>;

export function useCraftWorkspace(host: ModuleViewHost, tool: string) {
  const [job, setJob] = useState<WorkspaceJob>();
  const [submitting, setSubmitting] = useState(false);
  const active = job !== undefined && !craftFinalStates.includes(job.state);
  const id = active ? job.id : undefined;
  const currentJob = useEffectEvent(() => job);
  const { followJob } = host;
  useEffect(() => {
    if (id) return followJob(tool, currentJob() ?? id, value => {
      const next = jobSchema.safeParse(value).data;
      if (next) setJob(next);
    });
  }, [followJob, id, tool]);
  return {
    job, busy: submitting || active,
    async run(action: () => Promise<unknown>) {
      setSubmitting(true);
      setJob(undefined);
      try { setJob(jobSchema.safeParse(await action()).data); }
      finally { setSubmitting(false); }
    },
  };
}

export function useCraftAssets(read: ModuleViewHost['read'], revision: string | undefined, accepts: (asset: Asset) => boolean): Asset[] | undefined {
  const [value, setValue] = useState<Asset[]>();
  useEffect(() => {
    const stop = new AbortController();
    void loadAssets({ read, signal: stop.signal, accepts }).then(items => {
      if (!stop.signal.aborted) setValue(items);
    });
    return () => stop.abort();
  }, [read, revision, accepts]);
  return value;
}

async function loadAssets({ read, signal, accepts }: { read: ModuleViewHost['read']; signal: AbortSignal; accepts(asset: Asset): boolean }): Promise<Asset[]> {
  const assets: Asset[] = [];
  let after: string | undefined;
  do {
    const page = libraryPage.safeParse(await read('library.list', { limit: 100, after })).data;
    if (!page || signal.aborted) break;
    assets.push(...page.items.filter(accepts));
    after = page.next;
  } while (after);
  return assets;
}

export function CraftAssets({ assets }: { assets?: Asset[] }) {
  const t = useT();
  if (!assets) return <p>{t('Loading Library assets…')}</p>;
  if (!assets.length) return <p>{t('Import a supported file into the Library to use it here.')}</p>;
  return <SelectEntity name="assetId" label="Library asset" values={assets}/>;
}

export function CraftWorkspace({ title, job, children }: { title: string; job?: WorkspaceJob; children: ReactNode }) {
  const t = useT();
  return <WorkspaceFrame><section className="page">
    <header className="page-heading"><h1>{t(title)}</h1></header>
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
