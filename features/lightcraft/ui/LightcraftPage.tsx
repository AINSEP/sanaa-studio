import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LoadFailureNotice } from '@jini-ai/ui';
import { craftFinalStates, craftJob, monitoringNotice, rasterMime, type Asset, type ModulePageProps, type MonitoringError } from '@sanaa/contracts';

export function LightcraftPage({ host }: ModulePageProps) {
  const { t, readLibrary } = host;
  const [photos, setPhotos] = useState<Asset[]>();
  const model = useDevelop(host);
  useEffect(() => {
    let current = true;
    void readLibrary('image').then(value => {
      if (current) setPhotos((value ?? []).filter(photo => rasterMime.safeParse(photo.mime).success));
    });
    return () => { current = false; };
  }, [readLibrary]);
  return <section className="page">
    {photos?.length === 0 && <p>{t('Import a photo into the Library to develop it here.')}</p>}
    <form className="fields" onSubmit={model.submit}>
      <fieldset className="fields" disabled={model.busy || !photos?.length}>
        <label>{t('Library image')}<select name="assetId" required defaultValue="">
          <option value="">{t('Choose…')}</option>
          {photos?.map(photo => <option key={photo.id} value={photo.id}>{photo.name}</option>)}
        </select></label>
        <label>{t('Exposure')}<input name="exposure" type="number" min={-5} max={5} step={0.1} defaultValue={0} required/></label>
        <label>{t('Contrast')}<input name="contrast" type="number" min={-100} max={100} defaultValue={0} required/></label>
        <label>{t('Saturation')}<input name="saturation" type="number" min={-100} max={100} defaultValue={0} required/></label>
        <button className="button-primary" type="submit">{t('Apply photo adjustments')}</button>
      </fieldset>
    </form>
    {model.job && <JobSummary job={model.job} t={t} busy={model.busy}/>}
    {model.monitoring && <LoadFailureNotice {...monitoringNotice(t, model.monitoring, model.retryMonitoring)}/>}
  </section>;
}

function useDevelop({ invoke, followJob }: ModulePageProps['host']) {
  const [job, setJob] = useState<ReturnType<typeof parseJob>>();
  const [starting, setStarting] = useState(false);
  const [monitoring, setMonitoring] = useState<MonitoringError>();
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const track = (value: unknown) => {
    const next = parseJob(value);
    if (!next) return;
    stop.current?.();
    setMonitoring(undefined);
    setJob(next);
    stop.current = followJob('light.job.get', next, update => { setMonitoring(undefined); setJob(parseJob(update)); }, setMonitoring);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setStarting(true);
    setJob(undefined);
    void invoke('light.apply', { id: crypto.randomUUID(), assetId: data.get('assetId'), values: {
      'light.exposure': Number(data.get('exposure')), 'light.contrast': Number(data.get('contrast')),
      'color.saturation': Number(data.get('saturation')),
    } }).then(track).finally(() => setStarting(false));
  };
  return { job, monitoring, retryMonitoring: () => track(job), submit, busy: starting || (job !== undefined && !craftFinalStates.includes(job.state)) };
}

function JobSummary({ job, t, busy }: {
  job: NonNullable<ReturnType<typeof parseJob>>; t: ModulePageProps['host']['t']; busy: boolean;
}) {
  return <>
    <p role="status">{job.message ?? (busy ? t('Processing…') : t('Saved to Library.'))}
      {job.errorId && <> {job.errorId}</>}</p>
    {job.notices.map((notice, index) => <p key={index}>{notice}</p>)}
  </>;
}

function parseJob(value: unknown) { return craftJob.strip().safeParse(value).data; }
