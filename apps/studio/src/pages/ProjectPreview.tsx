import { Button } from '@jini-ai/ui-kit/react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject, type SyntheticEvent } from 'react';
import { LoadFailureNotice, useT } from '@jini-ai/ui';
import { job, monitoringNotice, type Job, type ProjectItem } from '@sanaa/contracts';
import { IndexIntro } from '../shared/page-chrome.js';
import type { Session } from '../shared/hooks.js';
import { PageActive } from '../shell/page-slots.js';
import { formatSeconds } from '../shared/time-format.js';
import { clipBounds } from './project-timeline.js';
import { newerJob } from '../shared/job-events.js';
import { jobPending, useVideoObservation } from '../shared/jobs.js';

export function ProjectPreview({ item, assetId, session, jobs, canProxy, atMs }: {
  item: ProjectItem; assetId: string; jobs: Job[]; session: Session; canProxy?: boolean; atMs?: number;
}) {
  const t = useT();
  const { current, monitoring, pending, url, queueing, generate } = useProxy({ session, jobs, assetId });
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

function useProxy({ session, jobs, assetId }: { session: Session; jobs: Job[]; assetId: string }) {
  const [live, setLive] = useState<Job>();
  const [queueing, setQueueing] = useState(false);
  const proxy = (item: Job) => item.request.operation === 'proxy' && item.request.assetId === assetId;
  const seed = live && proxy(live) ? live : jobs.find(proxy);
  const saved = jobs.find(item => item.id === seed?.id);
  const { current, monitoring } = useVideoObservation(session, { id: seed?.id, saved: newerJob(seed, saved) });
  const { pending, result } = proxyState(current);
  const cached = useCachedProxy(session, result?.previewId);
  const url = result?.assetId ? session.api.assetUrl(result.assetId) : cached;
  const generate = async () => {
    setQueueing(true);
    try {
      const started = job.safeParse(await session.invoke('video.proxy.create', { id: crypto.randomUUID(), assetId, cacheOnly: true }));
      if (started.success) setLive(started.data);
    } finally { setQueueing(false); }
  };
  return { current, monitoring, pending, url, queueing, generate };
}

function proxyState(current?: Job) {
  const pending = jobPending(current);
  const result = current?.state === 'succeeded' ? current.result : undefined;
  return { pending, result };
}

function useCachedProxy({ api, stamp }: Session, id?: string) {
  const url = id ? '/api/video-previews/' + encodeURIComponent(id) : undefined;
  const [loaded, setLoaded] = useState<string>();
  const probe = useMemo(() => ({ api, stamp, url }), [api, stamp, url]);
  useEffect(() => {
    const { api, url } = probe;
    if (!url) return;
    const controller = new AbortController();
    void api.request(url, { method: 'HEAD', signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setLoaded(response.ok ? url : undefined);
    }).catch(() => { if (!controller.signal.aborted) setLoaded(undefined); });
    return () => controller.abort();
  }, [probe]);
  return loaded === url ? loaded : undefined;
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
function usePauseOffScreen(video: RefObject<HTMLVideoElement | null>) {
  const onScreen = useContext(PageActive);
  useEffect(() => { if (!onScreen) video.current?.pause(); }, [onScreen, video]);
}

function usePlayheadClamp({ atMs, limit, range, seek, setPosition, video }: {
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
