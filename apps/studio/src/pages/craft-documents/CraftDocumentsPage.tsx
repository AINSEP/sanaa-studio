import { type ChangeEvent } from 'react';
import { designDocuments, figDocuments, type Asset, type ModulePageProps } from '@sanaa/contracts';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';
import { craftActions, useCraftActions, useCraftAssets } from './hooks.js';
import { assetUrl } from '../../shared/api.js';

export function FigcraftDocumentsPage({ host }: ModulePageProps) {
  return <CraftDocumentsPage host={host} engine="figcraft"/>;
}

export function DesigncraftDocumentsPage({ host }: ModulePageProps) {
  return <CraftDocumentsPage host={host} engine="designcraft"/>;
}

function CraftDocumentsPage({ host, engine }: ModulePageProps & { engine: 'figcraft' | 'designcraft' }) {
  const { t } = host;
  const assets = useCraftAssets(host.read, engine === 'figcraft' ? figDocuments : designDocuments, engine);
  const model = useCraftActions(craftActions(host, engine), host.followJob);
  return <WorkspaceFrame><section className="page">
    <PageHeader title={engine === 'figcraft' ? 'FigCraft' : 'DesignCraft'}/>
    {assets?.length === 0 ? <EmptyState icon="file-text-line" title={t('No compatible documents')} detail={t('Import a compatible document in Library to inspect or export it.')}/>
      : <section className="panel">
        <DocumentPicker assets={assets} model={model} t={t}/>
        <div className="row-actions">
          <button type="button" className="button-secondary" onClick={model.inspect} disabled={!model.assetId || model.busy}>{t('Inspect document')}</button>
          <button type="button" className="button-primary" onClick={model.exportPdf} disabled={!model.assetId || model.busy}>{t('Export PDF')}</button>
        </div>
        {model.text && <pre className="module-notice">{model.text}</pre>}
        <ExportResult model={model} t={t}/>
      </section>}
  </section></WorkspaceFrame>;
}

function DocumentPicker({ assets, model, t }: { assets?: Asset[]; model: ReturnType<typeof useCraftActions>; t: ModulePageProps['host']['t'] }) {
  const select = (event: ChangeEvent<HTMLSelectElement>) => model.select(event.currentTarget.value);
  return <label>{t('Library asset')}
    <select value={model.assetId} onChange={select} disabled={model.waiting || !assets}>
      <option value="">{assets ? t('Choose a document') : t('Loading documents…')}</option>
      {assets?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
  </label>;
}

function ExportResult({ model, t }: { model: ReturnType<typeof useCraftActions>; t: ModulePageProps['host']['t'] }) {
  const { job } = model;
  if (!job) return null;
  const result = job.resultAssetIds[0];
  if (job.state === 'succeeded' && result) {
    return <p role="status">{t('Saved to Library.')} <a href={assetUrl(result)} download="export.pdf">{t('Download PDF')}</a></p>;
  }
  if (job.message) return <p role="status">{t(job.message)} {job.errorId}</p>;
  return <div className="row-actions">
    <p role="status">{t('Exporting PDF…')}</p>
    {model.running && <button type="button" className="button-secondary" onClick={model.cancel} disabled={model.waiting}>{t('Cancel job')}</button>}
  </div>;
}
