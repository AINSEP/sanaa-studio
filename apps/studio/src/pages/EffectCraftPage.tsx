import { PageHeader } from '../shared/page-chrome.js';
import { useState, type FormEvent } from 'react';
import type { Asset, ModulePageProps } from '@sanaa/contracts';
import { CraftAssetPicker, CraftJobStatus } from './craft-controls.js';
import { useCraftJob } from './craft-job.js';
import './craft-pages.css';
import { field } from '../shared/controls.js';

const video = (asset: Asset) => asset.mime.startsWith('video/');
const formats = ['h264', 'hevc', 'av1', 'prores', 'webm'];
const formatLabels: Record<string, string> = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', prores: 'ProRes', webm: 'WebM' };

export function EffectCraftPage({ host }: ModulePageProps) {
  const { t, invoke } = host;
  const [assetId, choose] = useState('');
  const job = useCraftJob(host, 'effect.job.get');
  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const effect = field(new FormData(event.currentTarget), 'effect').trim();
    if (effect) void job.start(() => invoke('effect.apply', { id: crypto.randomUUID(), assetId, effect, layers: ['#1'] }));
  };
  const render = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const format = field(new FormData(event.currentTarget), 'format');
    void job.start(() => invoke('effect.export', { id: crypto.randomUUID(), assetId, format }));
  };
  const cancel = (id: string) => { void invoke('effect.job.cancel', { id }); };
  return <section className="page craft-page">
    <PageHeader title="EffectCraft"/>
    <div className="panel">
      <CraftAssetPicker host={host} kind="video" label="Library video" value={assetId} choose={choose} matches={video}/>
      <form onSubmit={apply}>
        <label>{t('Effect name or ID')}<input name="effect" required maxLength={160}/></label>
        <button type="submit" className="button-primary" disabled={!assetId || job.busy}>{t('Apply a visual effect')}</button>
      </form>
      <form onSubmit={render}>
        <label>{t('Format')}<select name="format">
          {formats.map(format => <option key={format} value={format}>{t(formatLabels[format] ?? format)}</option>)}
        </select></label>
        <button type="submit" className="button" disabled={!assetId || job.busy}>{t('Export a video with EffectCraft')}</button>
      </form>
      <CraftJobStatus host={host} job={job.job} monitoring={job.monitoring} cancel={cancel}/>
    </div>
  </section>;
}
