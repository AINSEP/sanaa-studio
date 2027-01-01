import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LoadFailureNotice } from '@jini-ai/ui';
import { craftFinalStates, craftJob, monitoringNotice, type Asset, type ModulePageProps, type MonitoringError } from '@sanaa/contracts';

export function PdfcraftPage({ host }: ModulePageProps) {
  const { t } = host;
  const files = useDocuments(host.readLibrary);
  const model = usePdfJobs(host);
  return <section className="page">
    {files?.length === 0 && <p>{t('Import a PDF into the Library to use these tools.')}</p>}
    <form className="fields" onSubmit={model.submit}>
      <fieldset className="fields" disabled={model.busy || !files?.length}>
        <label>{t('Library PDF')}<select name="assetId" defaultValue="" required>
          <option value="">{t('Choose…')}</option>
          {files?.map(file => <option key={file.id} value={file.id}>{file.name}</option>)}
        </select></label>
        <button type="submit" name="action" value="compress">{t('Compress a PDF')}</button>
        <label>{t('Pages per part')}<input name="every" type="number" min={1} defaultValue={1} required/></label>
        <button type="submit" name="action" value="split">{t('Split a PDF')}</button>
        <label>{t('Format')}<select name="format"><option value="png">{t('PNG')}</option><option value="jpeg">{t('JPEG')}</option></select></label>
        <button type="submit" name="action" value="export">{t('Export PDF pages')}</button>
      </fieldset>
    </form>
    {model.job && <JobSummary job={model.job} t={t} busy={model.busy}/>}
    {model.monitoring && <LoadFailureNotice {...monitoringNotice(t, model.monitoring, model.retryMonitoring)}/>}
  </section>;
}

function useDocuments(readLibrary: ModulePageProps['host']['readLibrary']) {
  const [files, setFiles] = useState<Asset[]>();
  useEffect(() => {
    let current = true;
    void readLibrary('document').then(value => {
      if (current) setFiles((value ?? []).filter(file => file.mime === 'application/pdf'));
    });
    return () => { current = false; };
  }, [readLibrary]);
  return files;
}

function usePdfJobs(host: ModulePageProps['host']) {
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
    stop.current = host.followJob('pdf.job.get', next, update => { setMonitoring(undefined); setJob(parseJob(update)); }, setMonitoring);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(event.currentTarget, submitter);
    setStarting(true);
    setJob(undefined);
    void start(host.invoke, data).then(track).finally(() => setStarting(false));
  };
  return { job, monitoring, retryMonitoring: () => track(job), submit, busy: starting || (job !== undefined && !craftFinalStates.includes(job.state)) };
}

function start(invoke: ModulePageProps['host']['invoke'], data: FormData) {
  const source = { id: crypto.randomUUID(), assetId: data.get('assetId') };
  if (data.get('action') === 'export') return invoke('pdf.export', { ...source, format: data.get('format') });
  if (data.get('action') === 'split') return invoke('pdf.split', { ...source, every: Number(data.get('every')) });
  return invoke('pdf.compress', source);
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
