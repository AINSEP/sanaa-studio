import type { Asset, ModulePageProps } from '@sanaa/contracts';
import { field, Fields } from '../shared/controls.js';
import { CraftAssets, CraftWorkspace, useCraftAssets, useCraftWorkspace } from './craft-workspace.js';

const accepts = ({ mime }: Asset) => ['image/svg+xml', 'application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(mime);

export function VectorCraftPage({ host }: ModulePageProps) {
  const { t, invoke, read } = host;
  const { job, monitoring, busy, run } = useCraftWorkspace(host, 'vector.job.get');
  const assets = useCraftAssets(read, job?.state === 'succeeded' ? job.id : undefined, { accepts });
  const convert = (data: FormData) => run(() => invoke('vector.convert', {
    id: crypto.randomUUID(), assetId: field(data, 'assetId'), format: field(data, 'format'),
  }));
  return <CraftWorkspace title="VectorCraft" job={job} monitoring={monitoring}>
    {assets?.length ? <div className="panel media-shelf">
      <Fields title="Convert artwork" button="Convert" primary disabled={busy} onSubmit={convert}>
        <CraftAssets assets={assets}/>
        <label>{t('Format')}<select name="format">
          <option value="svg">{t('SVG')}</option><option value="png">{t('PNG')}</option><option value="pdf">{t('PDF')}</option>
        </select></label>
      </Fields>
    </div> : <CraftAssets assets={assets}/>}
  </CraftWorkspace>;
}
