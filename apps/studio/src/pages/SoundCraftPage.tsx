import { Button } from '@jini-ai/ui-kit/react';
import { useState, type ChangeEvent } from 'react';
import type { ModulePageProps } from '@sanaa/contracts';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { CraftAssetPicker, CraftJobStatus, useCraftAssets } from './CraftPageControls.js';
import { useCraftJob } from './craft-job.js';

export default function SoundCraftPage({ host }: ModulePageProps) {
  const { t } = host;
  const [kind, setKind] = useState<'audio' | 'video'>('audio');
  const [selected, setSelected] = useState('');
  const [gain, setGain] = useState('-6');
  const model = useCraftJob(host, 'sound.job.get');
  const library = useCraftAssets(host.read, kind, model.revision);
  const assetId = library.items.some(item => item.id === selected) ? selected : '';
  const db = Number(gain);
  const select = (event: ChangeEvent<HTMLSelectElement>) => setSelected(event.target.value);
  const changeKind = (event: ChangeEvent<HTMLSelectElement>) => {
    setSelected('');
    setKind(event.target.value === 'video' ? 'video' : 'audio');
  };
  const changeGain = (event: ChangeEvent<HTMLInputElement>) => setGain(event.target.value);
  const mix = () => model.start(() => host.invoke('sound.mix', { id: crypto.randomUUID(), assetId, db }));
  const exportWav = () => model.start(() => host.invoke('sound.export', { id: crypto.randomUUID(), assetId, format: 'wav' }));
  return <WorkspaceFrame><section className="page">
    <PageHeader eyebrow="Modules" title="SoundCraft" subtitle="Adjust volume or export the audio from a Library item."/>
    <div className="panel">
      <label>{t('Source type')} <select value={kind} onChange={changeKind}>
        <option value="audio">{t('Audio')}</option><option value="video">{t('Video')}</option>
      </select></label>
      <CraftAssetPicker t={t} library={library} value={assetId} select={select}/>
      <label>{t('Track volume (dB)')} <input type="number" min="-144" max="12" step="0.5" value={gain} onChange={changeGain}/></label>
      <Button variant="secondary" agentHandle="sound-apply-volume" onPress={mix} disabled={model.busy || !assetId || gain === '' || db < -144 || db > 12}>{t('Apply volume')}</Button>
      <Button variant="secondary" agentHandle="sound-export-wav" onPress={exportWav} disabled={model.busy || !assetId}>{t('Export WAV')}</Button>
      <CraftJobStatus model={model} t={t}/>
    </div>
  </section></WorkspaceFrame>;
}
