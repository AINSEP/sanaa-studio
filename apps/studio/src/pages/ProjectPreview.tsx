import { Button } from '@jini-ai/ui-kit/react';
import { useCallback, useContext, useEffect, useRef, useState, type RefObject, type SyntheticEvent } from 'react';
import { LoadFailureNotice, useT } from '@jini-ai/ui';
import { monitoringNotice, type Job, type ProjectItem } from '@sanaa/contracts';
import { IndexIntro } from '../shared/page-chrome.js';
import type { Session } from '../shared/hooks.js';
import { PageActive } from '../shell/page-slots.js';
import { formatSeconds } from '../shared/time-format.js';
import { clipBounds } from './project-timeline.js';
import { useProxy } from './project-proxy.js';

export function ProjectPreview({ item, assetId, session, jobs, canProxy, atMs, usePreview = useProxy }: {
  item: ProjectItem; assetId: string; jobs: Job[]; session: Session; canProxy?: boolean; atMs?: number; usePreview?: typeof useProxy;
}) {
  const t = useT();
  const { current, monitoring, pending, url, queueing, generate } = usePreview({ session, jobs, assetId });
  return <section className="panel type-panel project-preview">
    <IndexIntro title="Clip preview" detail="Play or scrub a silent 540p proxy without changing the source clip."/>
    {url && <ProxyPlayer key={url} url={url} range={clipBounds(item)} atMs={atMs}/>}
    <ProxyStatus {...{ current, pending, canProxy, asset: url }}/>
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
    {!pending && <Button variant="secondary" agentHandle="project-generate-preview" disabled={queueing || !canProxy} onPress={generate}>
      {t(url ? 'Rebuild proxy' : 'Generate proxy')}
    </Button>}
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

function ProxyPlayer({ url, range, atMs }: { url: string; range: { start: number; end: number }; atMs?: number }) {
  const t = useT();
  const ref = useRef<HTMLVideoElement>(null);
  const [position, setPosition] = useState(range.start);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const limit = Math.max(range.start, Math.min(range.end, duration));
  const seek = useCallback((ms: number) => {
    if (ref.current) ref.current.currentTime = ms / 1000;
    setPosition(ms);
  }, []);
  usePlayheadClamp({ atMs, limit, range, seek, setPosition, video: ref });
  usePauseOffScreen(ref);
  const toggle = () => {
    const video = ref.current;
    if (!video) return;
    if (!video.paused) { video.pause(); return; }
    if (video.currentTime * 1000 >= limit) seek(range.start);
    void video.play().catch(() => setFailed(true));
  };
  const ready = ({ currentTarget: video }: SyntheticEvent<HTMLVideoElement>) => {
    const loaded = Number.isFinite(video.duration) ? Math.floor(video.duration * 1000) : 0;
    setDuration(loaded);
    if (Math.floor(Math.min(range.end, loaded)) > range.start) seek(range.start);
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
      <Button variant="secondary" agentHandle="project-toggle-preview" disabled={failed || limit <= range.start} onPress={toggle}>{t(playing ? 'Pause preview' : 'Play preview')}</Button>
      <label>{t('Scrub preview')}<input type="range" min={range.start} max={limit} step={1} disabled={failed || limit <= range.start}
        value={position} onChange={event => seek(event.currentTarget.valueAsNumber)}/></label>
      <output>{formatSeconds(position)}</output>
    </div>
  </>;
}

/** The panel stays mounted off screen, where a playing preview would only use the processor. */
export function usePauseOffScreen(video: RefObject<HTMLVideoElement | null>) {
  const onScreen = useContext(PageActive);
  useEffect(() => { if (!onScreen) video.current?.pause(); }, [onScreen, video]);
}

export function usePlayheadClamp({ atMs, limit, range, seek, setPosition, video }: {
  atMs?: number; limit: number; range: { start: number; end: number }; seek: (ms: number) => void;
  setPosition: (value: number | ((current: number) => number)) => void; video: { current: HTMLVideoElement | null };
}) {
  useEffect(() => {
    const element = video.current;
    const now = (element?.currentTime ?? 0) * 1000;
    const clamped = Math.max(range.start, Math.min(limit, atMs ?? now));
    if (atMs !== undefined) element?.pause();
    if (limit > range.start && clamped !== now) {
      if (now > limit) element?.pause();
      seek(clamped);
    } else setPosition(clamped);
  }, [atMs, limit, range.start, seek, setPosition, video]);
}
