import { useEffect, useMemo, useState } from 'react';
import { job, type Job } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';
import { newerJob } from '../shared/job-events.js';
import { jobPending, useVideoObservation } from '../shared/jobs.js';

export function proxyChoice(jobs: Job[], assetId: string, live?: Job) {
  const proxy = (item: Job) => item.request.operation === 'proxy' && item.request.assetId === assetId;
  const seed = live && proxy(live) ? live : jobs.find(proxy);
  const saved = jobs.find(item => item.id === seed?.id);
  return { id: seed?.id, saved: newerJob(seed, saved) };
}

export function useProxy({ session, jobs, assetId }: { session: Session; jobs: Job[]; assetId: string }) {
  const [live, setLive] = useState<Job>();
  const [queueing, setQueueing] = useState(false);
  const { current, monitoring } = useVideoObservation(session, proxyChoice(jobs, assetId, live));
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
