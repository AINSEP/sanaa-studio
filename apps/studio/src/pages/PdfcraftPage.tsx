import type { FormEvent } from 'react';
import type { Asset, ModulePageProps } from '@sanaa/contracts';
import { CraftJobLine } from './craft-controls.js';
import { useCraftJob } from './craft-job.js';
import { CraftLibraryProblem, useCraftAssets } from './craft-workspace.js';

const source = { kind: 'document', accepts: ({ mime }: Asset) => mime === 'application/pdf' } as const;

export function PdfcraftPage({ host }: ModulePageProps) {
  const { t, read } = host;
  const files = useCraftAssets(read, undefined, source);
  const model = usePdfJobs(host);
  return <section className="page">
    {files?.length === 0 && !files.incomplete && <p>{t('Import a PDF into the Library to use these tools.')}</p>}
    <CraftLibraryProblem assets={files} t={t}/>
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
    <CraftJobLine model={model} t={t}/>
  </section>;
}

function usePdfJobs(host: ModulePageProps['host']) {
  const model = useCraftJob(host, 'pdf.job.get');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(event.currentTarget, submitter);
    void model.start(() => startJob(host.invoke, data));
  };
  return { ...model, submit };
}

function startJob(invoke: ModulePageProps['host']['invoke'], data: FormData) {
  const source = { id: crypto.randomUUID(), assetId: data.get('assetId') };
  if (data.get('action') === 'export') return invoke('pdf.export', { ...source, format: data.get('format') });
  if (data.get('action') === 'split') return invoke('pdf.split', { ...source, every: Number(data.get('every')) });
  return invoke('pdf.compress', source);
}
