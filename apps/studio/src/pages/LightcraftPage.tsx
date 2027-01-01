import type { FormEvent } from 'react';
import { rasterMime, type Asset, type ModulePageProps } from '@sanaa/contracts';
import { field } from '../shared/controls.js';
import { CraftJobLine } from './craft-controls.js';
import { useCraftJob } from './craft-job.js';
import { CraftLibraryProblem, useCraftAssets } from './craft-workspace.js';

const source = { kind: 'image', accepts: ({ mime }: Asset) => rasterMime.safeParse(mime).success } as const;

export function LightcraftPage({ host }: ModulePageProps) {
  const { t, read } = host;
  const model = useDevelop(host);
  const photos = useCraftAssets(read, undefined, source);
  return <section className="page">
    {photos?.length === 0 && !photos.incomplete && <p>{t('Import a photo into the Library to develop it here.')}</p>}
    <CraftLibraryProblem assets={photos} t={t}/>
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
    <CraftJobLine model={model} t={t}/>
  </section>;
}

function useDevelop(host: ModulePageProps['host']) {
  const model = useCraftJob(host, 'light.job.get');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void model.start(() => host.invoke('light.apply', { id: crypto.randomUUID(), assetId: field(data, 'assetId'), values: {
      'light.exposure': Number(data.get('exposure')), 'light.contrast': Number(data.get('contrast')),
      'color.saturation': Number(data.get('saturation')),
    } }));
  };
  return { ...model, submit };
}
