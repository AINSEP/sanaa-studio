import { Button } from '@jini-ai/ui-kit/react';
import { useState, type ChangeEvent } from 'react';
import type { Asset, ModulePageProps } from '@sanaa/contracts';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { CraftAssetPicker, CraftJobStatus, useCraftAssets } from './CraftPageControls.js';
import { useCraftJob } from './craft-job.js';

export default function TextureCraftPage({ host }: ModulePageProps) {
  const { t } = host;
  const [selected, setSelected] = useState('');
  const model = useCraftJob(host, 'texture.job.get');
  const library = useCraftAssets(host.read, 'project', model.revision);
  const projects = library.items.filter(isTextureProject);
  const assetId = projects.some(item => item.id === selected) ? selected : '';
  const select = (event: ChangeEvent<HTMLSelectElement>) => setSelected(event.target.value);
  const generate = () => model.start(() => host.invoke('texture.generate', { id: crypto.randomUUID() }));
  const exportPng = () => model.start(() => host.invoke('texture.export', { id: crypto.randomUUID(), assetId, format: 'png' }));
  return <WorkspaceFrame><section className="page">
    <PageHeader eyebrow="Modules" title="TextureCraft" subtitle="Create a texture project or export its maps to the Library."/>
    <div className="panel">
      <Button variant="secondary" agentHandle="texture-generate" onPress={generate} disabled={model.busy}>{t('Generate texture project')}</Button>
      <CraftAssetPicker t={t} library={library} items={projects} value={assetId} select={select}/>
      <Button variant="secondary" agentHandle="texture-export-png" onPress={exportPng} disabled={model.busy || !assetId}>{t('Export PNG maps')}</Button>
      <CraftJobStatus model={model} t={t}/>
    </div>
  </section></WorkspaceFrame>;
}

function isTextureProject(asset: Asset) {
  return asset.mime === 'application/x-craft-project' &&
    (/\.tcraft$/i.test(asset.importReceipt?.name ?? asset.name) || asset.provenance?.operation.startsWith('texture.') === true);
}
