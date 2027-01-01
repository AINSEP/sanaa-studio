import { LoadFailureNotice } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { type ChangeEvent } from 'react';
import { designDocuments, figDocuments, monitoringNotice, type ModulePageProps } from '@sanaa/contracts';
import { LibraryProblem } from '../../shared/library-problem.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';
import { craftActions, useCraftActions, useCraftDocuments } from './hooks.js';
import { assetUrl } from '../../shared/api.js';
import type { CraftAssetList } from '../craft-workspace.js';

export function FigcraftDocumentsPage({ host }: ModulePageProps) {
  return <CraftDocumentsPage host={host} engine="figcraft"/>;
}

export function DesigncraftDocumentsPage({ host }: ModulePageProps) {
  return <CraftDocumentsPage host={host} engine="designcraft"/>;
}

function CraftDocumentsPage({ host, engine }: ModulePageProps & { engine: 'figcraft' | 'designcraft' }) {
  const { t } = host;
  const assets = useCraftDocuments(host.read, engine === 'figcraft' ? figDocuments : designDocuments, engine);
  const model = useCraftActions(craftActions(host, engine), host.followJob);
  return <WorkspaceFrame><section className="page">
    <PageHeader title={engine === 'figcraft' ? 'FigCraft' : 'DesignCraft'}/>
    {assets?.length === 0 && !assets.incomplete ? <EmptyState icon="file-text-line" title={t('No compatible documents')} detail={t('Import a compatible document in Library to inspect or export it.')}/>
      : <section className="panel">
        <DocumentPicker assets={assets} model={model} t={t}/>
        <div className="row-actions">
          <Button variant="secondary" agentHandle="craft-document-inspect" className="button-secondary" onPress={model.inspect} disabled={!model.assetId || model.busy}>{t('Inspect document')}</Button>
          <button type="button" className="button-primary" onClick={model.exportPdf} disabled={!model.assetId || model.busy}>{t('Export PDF')}</button>
        </div>
        {model.text && <pre className="module-notice">{model.text}</pre>}
        <ExportResult model={model} t={t}/>
      </section>}
  </section></WorkspaceFrame>;
}

function DocumentPicker({ assets, model, t }: { assets?: CraftAssetList; model: ReturnType<typeof useCraftActions>; t: ModulePageProps['host']['t'] }) {
  const select = (event: ChangeEvent<HTMLSelectElement>) => model.select(event.currentTarget.value);
  return <>
    {assets?.incomplete && <LibraryProblem t={t} read={{ ...assets.problem, state: assets.length ? 'incomplete' : 'failed' }} retry={() => assets.retry?.()}/>}
    <label>{t('Library asset')}
      <select value={model.assetId} onChange={select} disabled={model.waiting || !assets}>
        <option value="">{assets ? t('Choose a document') : t('Loading documents…')}</option>
        {assets?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
  </>;
}

type Actions = ReturnType<typeof useCraftActions>;

function ExportResult({ model, t }: { model: Actions; t: ModulePageProps['host']['t'] }) {
  const { job, monitoring } = model;
  if (!job) return null;
  return <>
    <ExportState model={model} job={job} t={t}/>
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
  </>;
}

function ExportState({ model, job, t }: { model: Actions; job: NonNullable<Actions['job']>; t: ModulePageProps['host']['t'] }) {
  const result = job.resultAssetIds[0];
  if (job.state === 'succeeded' && result) {
    return <p role="status">{t('Saved to Library.')} <a href={assetUrl(result)} download="export.pdf">{t('Download PDF')}</a></p>;
  }
  if (job.message) return <p role="status">{t(job.message)} {job.errorId}</p>;
  return <div className="row-actions">
    <p role="status">{t('Exporting PDF…')}</p>
    {model.running && <Button variant="secondary" agentHandle="craft-document-cancel" className="button-secondary" onPress={model.cancel} disabled={model.waiting}>{t('Cancel job')}</Button>}
  </div>;
}
