import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { useT } from '@jini-ai/ui';
import { job, type Job, type ProjectItem } from '@sanaa/contracts';
import { IndexIntro } from '../shared/page-chrome.js';
import type { Session } from '../shared/hooks.js';
import { clipBounds, seconds } from './project-timeline.js';
import { useJobEvents } from './video-model.js';

export function ProjectPreview({ item, assetId, session, jobs, canProxy, atMs }: {
  item: ProjectItem; assetId: string; jobs: Job[]; session: Session; canProxy?: boolean; atMs?: number;
}) {
  const t = useT();
  const { current, pending, asset, queueing, generate } = useProxy({ session, jobs, assetId });
  return <section className="panel type-panel project-preview">
    <IndexIntro title="Clip preview" detail="Play or scrub a silent 540p proxy without changing the source clip."/>
    {asset && <ProxyPlayer key={asset} url={session.api.assetUrl(asset)} range={clipBounds(item)} atMs={atMs}/>}
    <ProxyStatus {...{ current, pending, asset, canProxy }}/>
    {!pending && <button type="button" disabled={queueing || !canProxy} onClick={generate}>
      {t(asset ? 'Rebuild proxy' : 'Generate proxy')}
    </button>}
  </section>;
}

function ProxyStatus({ current, pending, asset, canProxy }: { current?: Job; pending: boolean; asset?: string; canProxy?: boolean }) {
  const t = useT();
  if (pending) return <p role="status">{t('Generating preview proxy…')}</p>;
  if (current?.state === 'failed' || current?.state === 'cancelled') return <p role="status">{current.message ?? t('Proxy generation did not finish.')}</p>;
  if (asset) return null;
  if (canProxy === undefined) return <p role="status">{t('Checking video tools…')}</p>;
  if (!canProxy) return <p>{t('This preview needs the verified FFmpeg package.')}</p>;
  return null;
}

function useProxy({ session, jobs, assetId }: { session: Session; jobs: Job[]; assetId: string }) {
  const [live, setLive] = useState<Job>();
  const [queueing, setQueueing] = useState(false);
  const saved = jobs.find(item => item.request.operation === 'proxy' && item.request.assetId === assetId);
  const current = live ?? saved;
  const pending = current?.state === 'queued' || current?.state === 'running';
  const asset = current?.state === 'succeeded' ? current.result?.assetId : undefined;
  useJobEvents({ api: session.api, selected: pending ? current.id : undefined, setLive, refresh: session.refresh });
  const generate = async () => {
    setQueueing(true);
    try {
      const started = job.safeParse(await session.invoke('video.proxy.create', { id: crypto.randomUUID(), assetId }));
      if (started.success) setLive(started.data);
    } finally { setQueueing(false); }
  };
  return { current, pending, asset, queueing, generate };
}

function ProxyPlayer({ url, range, atMs }: { url: string; range: { start: number; end: number }; atMs?: number }) {
  const t = useT();
  const ref = useRef<HTMLVideoElement>(null);
  const [position, setPosition] = useState(range.start);
  const [limit, setLimit] = useState(range.start);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const seek = useCallback((ms: number) => {
    if (ref.current) ref.current.currentTime = ms / 1000;
    setPosition(ms);
  }, []);
  useEffect(() => {
    if (atMs === undefined || limit <= range.start) return;
    ref.current?.pause();
    seek(Math.max(range.start, Math.min(limit, atMs)));
  }, [atMs, limit, range.start, seek]);
  const toggle = () => {
    const video = ref.current;
    if (!video) return;
    if (!video.paused) { video.pause(); return; }
    if (video.currentTime * 1000 >= limit) seek(range.start);
    void video.play().catch(() => setFailed(true));
  };
  const ready = ({ currentTarget: video }: SyntheticEvent<HTMLVideoElement>) => {
    const end = Math.floor(Math.min(range.end, video.duration * 1000));
    setLimit(Math.max(range.start, end));
    if (end > range.start) seek(range.start);
  };
  const tick = ({ currentTarget: video }: SyntheticEvent<HTMLVideoElement>) => {
    const now = video.currentTime * 1000;
    if (now > limit + 1) {
      video.pause();
      seek(limit);
    } else setPosition(now);
  };
  return <>
    <video ref={ref} src={url} preload="metadata" muted playsInline aria-label={t('Preview video')}
      onLoadedMetadata={ready} onTimeUpdate={tick} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onError={() => setFailed(true)}/>
    {failed && <p role="status">{t('This browser could not play the preview proxy.')}</p>}
    <div className="project-player">
      <button type="button" disabled={failed || limit <= range.start} onClick={toggle}>{t(playing ? 'Pause preview' : 'Play preview')}</button>
      <label>{t('Scrub preview')}<input type="range" min={range.start} max={limit} step={1} disabled={failed || limit <= range.start}
        value={position} onChange={event => seek(event.currentTarget.valueAsNumber)}/></label>
      <output>{seconds(position)}</output>
    </div>
  </>;
}
