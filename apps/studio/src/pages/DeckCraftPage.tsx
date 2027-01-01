import { Button } from '@jini-ai/ui-kit/react';
import { PageHeader } from '../shared/page-chrome.js';
import { useState, type FormEvent } from 'react';
import { isNativeCraftAsset, pptxMime, type Asset, type ModulePageProps, type ModuleViewHost } from '@sanaa/contracts';
import { z } from 'zod';
import { field } from '../shared/controls.js';
import { CraftAssetPicker, CraftJobStatus } from './craft-controls.js';
import { useCraftJob } from './craft-job.js';
import './craft-pages.css';

const inspected = z.object({ assetId: z.string(), inspection: z.string() });
function presentation(asset: Asset) {
  if (asset.mime === pptxMime) return true;
  return isNativeCraftAsset(asset, 'deckcraft') ||
    (asset.mime === 'application/x-craft-project' && asset.provenance?.operation.startsWith('deck.') === true);
}

export function DeckCraftPage({ host }: ModulePageProps) {
  const { t } = host;
  const [assetId, choose] = useState('');
  const model = useDeckActions(host, assetId);
  const showInspection = model.inspection?.assetId === assetId;
  return <section className="page craft-page">
    <PageHeader title="DeckCraft"/>
    <div className="panel">
      <CraftAssetPicker host={host} label="Library presentation" value={assetId} choose={choose} matches={presentation}/>
      <Button variant="secondary" agentHandle="deck-inspect" className="button" disabled={!assetId} onPress={model.inspect}>{t('Inspect presentation')}</Button>
      <Button variant="secondary" agentHandle="deck-export-pdf" className="button" disabled={!assetId || model.busy} onPress={model.exportPdf}>{t('Export slides to PDF')}</Button>
      <form onSubmit={model.add}>
        <label>{t('Slide title')}<input name="title" maxLength={4096}/></label>
        <label>{t('Slide body')}<textarea name="body" maxLength={4096}/></label>
        <button type="submit" className="button-primary" disabled={!assetId || model.busy}>{t('Add a slide')}</button>
      </form>
      {showInspection && <pre aria-label={t('Presentation inspection')}>{model.inspection?.inspection}</pre>}
      <CraftJobStatus host={host} job={model.job} monitoring={model.monitoring} cancel={model.cancel}/>
    </div>
  </section>;
}

function useDeckActions(host: ModuleViewHost, assetId: string) {
  const { invoke } = host;
  const job = useCraftJob(host, 'deck.job.get');
  const [inspection, setInspection] = useState<z.output<typeof inspected>>();
  return {
    ...job, inspection,
    async inspect() { setInspection(inspected.safeParse(await invoke('deck.inspect', { assetId })).data); },
    exportPdf() { void job.start(() => invoke('deck.export', { id: crypto.randomUUID(), assetId, format: 'pdf' })); },
    add(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const params = { id: crypto.randomUUID(), assetId, title: field(data, 'title'), body: field(data, 'body') };
      void job.start(() => invoke('deck.add_slide', params));
    },
    cancel(id: string) { void invoke('deck.job.cancel', { id }); },
  };
}
