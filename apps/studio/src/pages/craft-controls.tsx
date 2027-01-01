import { LoadFailureNotice } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { asset, monitoringNotice, type Asset, type MediaKind, type ModuleViewHost } from '@sanaa/contracts';
import { assetUrl } from '../shared/api.js';
import { usePicker } from './craft-assets.js';
import { craftJobLabels, jobRunning, outcomeText, type CraftJobModel, type CraftJobView } from './craft-job.js';
import { LibraryProblem } from '../shared/library-problem.js';

type Picker = {
  host: ModuleViewHost; value: string; choose(id: string): void; label: string;
  kind?: MediaKind; matches(asset: Asset): boolean;
};

export function CraftAssetPicker({ host, value, choose, label, kind, matches }: Picker) {
  const { t, read } = host;
  const { items, more: loadMore, loading, result, retry } = usePicker(read, kind);
  const next = Boolean(loadMore) && result.state !== 'incomplete';
  const chooseAsset = (event: ChangeEvent<HTMLSelectElement>) => choose(event.currentTarget.value);
  return <>
    <label>{t(label)}<select required value={value} onChange={chooseAsset}>
      <option value="">{t(loading ? 'Loading media…' : 'Choose from the Library')}</option>
      {items.filter(matches).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <LibraryProblem t={t} read={result} retry={retry}/>
    {next && <Button variant="secondary" agentHandle="craft-load-more-media" className="button" disabled={loading} onPress={loadMore}>{t('More from the Library')}</Button>}
  </>;
}

export function CraftJobStatus({ job, monitoring, host, cancel }: {
  job?: CraftJobView; monitoring: CraftJobModel['monitoring']; host: ModuleViewHost; cancel(id: string): void;
}) {
  if (!job) return null;
  const { t } = host;
  const running = jobRunning(job);
  const stop = () => cancel(job.id);
  return <><div className="notice" role="status">
    <p>{t(craftJobLabels[job.state])}</p>
    {running && <><progress aria-label={t('Edit progress')} max={1} value={job.progress ?? undefined}/><Button variant="secondary" agentHandle="craft-cancel-edit" className="button" onPress={stop}>{t('Cancel edit')}</Button></>}
    {job.message && <p>{t(job.message)}{job.errorId && ' (' + job.errorId + ')'}</p>}
    {job.notices.map(notice => <p key={notice}>{t(notice)}</p>)}
    {job.resultAssetIds.map(id => <CraftDownload key={id} id={id} host={host}/>)}
  </div>
  {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
  </>;
}

/** The job on one line, for a page without its own progress and cancel controls. */
export function CraftJobLine({ model, t }: { model: Pick<CraftJobModel, 'job' | 'monitoring'>; t: ModuleViewHost['t'] }) {
  const { job, monitoring } = model;
  return <>
    {job && <>
      <p role="status">{jobRunning(job) ? job.message ?? t('Processing…') : outcomeText(job, t)}
        {job.errorId && <> {job.errorId}</>}</p>
      {job.notices.map((notice, index) => <p key={index}>{notice}</p>)}
    </>}
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
  </>;
}

function CraftDownload({ id, host: { t, read } }: { id: string; host: ModuleViewHost }) {
  const [name, setName] = useState<string>();
  useEffect(() => {
    let active = true;
    void read('asset.get', { id }).then(value => {
      if (active) setName(asset.safeParse(value).data?.name);
    });
    return () => { active = false; };
  }, [id, read]);
  return name && <a href={assetUrl(id)} download={name}>{t('Download result')}</a>;
}
