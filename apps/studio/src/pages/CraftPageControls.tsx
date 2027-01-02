import { LoadFailureNotice } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import type { ChangeEvent } from 'react';
import { monitoringNotice, type Asset, type ModuleViewHost } from '@sanaa/contracts';
export { usePicker as useCraftAssets } from './craft-assets.js';
import { LibraryProblem } from '../shared/library-problem.js';
import type { usePicker } from './craft-assets.js';
import { outcomeText, type CraftJobModel } from './craft-job.js';

export function CraftAssetPicker({ t, library, items = library.items, value, select }: {
  t: ModuleViewHost['t']; library: ReturnType<typeof usePicker>;
  /** The loaded items this page accepts, when that is not all of them. */
  items?: readonly Asset[]; value: string; select(event: ChangeEvent<HTMLSelectElement>): void;
}) {
  return <>
    <label>{t('Library source')} <select value={value} onChange={select}>
      <option value="">{t('Choose a Library item')}</option>
      {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <LibraryProblem t={t} read={library.result} retry={library.retry}/>
    {library.more && library.result.state !== 'incomplete' && <Button variant="secondary" agentHandle="craft-load-more-library" onPress={library.more}>{t('Load more Library items')}</Button>}
  </>;
}

type Status = { model: Pick<CraftJobModel, 'busy' | 'job' | 'monitoring'>; t: ModuleViewHost['t'] };

export function CraftJobStatus({ model, t }: Status) {
  const { monitoring } = model;
  return <>
    <JobState model={model} t={t}/>
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
  </>;
}

function JobState({ model, t }: Status) {
  const { job } = model;
  if (model.busy) return <progress max={1} value={job?.progress ?? undefined} aria-label={t('Craft job progress')}/>;
  if (!job) return null;
  return <>
    <p role="status">{outcomeText(job, t)}{job.errorId && ' (' + job.errorId + ')'}</p>
    {job.notices.map(notice => <p key={notice}>{t(notice)}</p>)}
  </>;
}
