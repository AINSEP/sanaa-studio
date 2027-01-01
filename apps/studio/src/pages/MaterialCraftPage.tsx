import type { Asset, ModulePageProps } from '@sanaa/contracts';
import { field, Fields } from '../shared/controls.js';
import { CraftAssets, CraftWorkspace, useCraftAssets, useCraftWorkspace } from './craft-workspace.js';

const accepts = ({ mime, name }: Asset) => mime === 'application/x-craft-project' && /\.(?:mcraft|sbs)$/i.test(name);

export function MaterialCraftPage({ host }: ModulePageProps) {
  const { t, invoke, read } = host;
  const { job, monitoring, busy, run } = useCraftWorkspace(host, 'material.job.get');
  const assets = useCraftAssets(read, job?.state === 'succeeded' ? job.id : undefined, { accepts });
  const generate = (data: FormData) => run(() => invoke('material.generate', {
    id: crypto.randomUUID(), template: field(data, 'template'),
  }));
  const bake = (data: FormData) => run(() => invoke('material.export', {
    id: crypto.randomUUID(), assetId: field(data, 'assetId'), format: 'png',
  }));
  return <CraftWorkspace title="MaterialCraft" job={job} monitoring={monitoring}>
    <div className="panel media-shelf">
      <Fields title="Generate a material" button="Generate" primary disabled={busy} onSubmit={generate}>
        <label>{t('Template')}<select name="template">
          <option value="atomics">{t('Atomics')}</option><option value="pbr">{t('PBR')}</option><option value="empty">{t('Empty')}</option>
        </select></label>
      </Fields>
      {assets?.length ? <Fields title="Bake material maps" button="Bake maps" disabled={busy} onSubmit={bake}>
        <CraftAssets assets={assets}/>
      </Fields> : <CraftAssets assets={assets}/>}
    </div>
  </CraftWorkspace>;
}
