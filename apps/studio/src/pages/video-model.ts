import { useEffect, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { asset, ffmpegStatus, job, type Job } from '@sanaa/contracts';
import { z } from 'zod';
import { field, listResponse } from '../shared/controls.js';
import { usePageContext, type Session, useReadState } from '../shared/hooks.js';
import { streamJob } from '../shared/job-events.js';

const list = listResponse(asset);
const jobsSchema = z.array(job);
export function useVideo(session: Session, useTHook = useT) {
  const { api, stamp, invoke } = session;
  const t = useTHook();
  const [selected, select] = useState<string>();
  const [live, setLive] = useState<Job>();
  const statusRead = useReadState({ api, stamp, id: 'media.ffmpeg.status', args: '{}', schema: ffmpegStatus }), status = statusRead.value;
  const assetsRead = useReadState({ api, stamp, id: 'library.list', args: '{"kind":"video"}', schema: list }), assets = assetsRead.value?.items.filter(asset => asset.mime.startsWith('video/')) ?? [];
  const jobsRead = useReadState({ api, stamp, id: 'video.jobs.list', args: '{}', schema: jobsSchema }), jobs = jobsRead.value ?? [];
  const current = reconcileJob(live?.id === selected ? live : undefined, jobs.find(item => item.id === selected));
  usePageContext({ api, route: '/video', selected: selected ? [selected] : [], scope: { jobId: selected }, visible: [...assets, ...jobs].map(value => value.id) });
  useJobEvents({ api, selected, setLive, refresh: session.refresh });
  const start = async (call: Promise<unknown>) => {
    const parsed = job.safeParse(await call);
    if (parsed.success) select(parsed.data.id);
  };
  return { failures: [statusRead, assetsRead, jobsRead],
    t, status, assets, jobs, current, select, refresh: session.refresh,
    install: () => invoke('media.ffmpeg.install', {}),
    probe: (data: FormData) => start(invoke('video.probe', source(data))),
    poster: (data: FormData) => start(invoke('video.poster', { ...source(data), atMs: Number(field(data, 'at')) })),
    trim: (data: FormData) => start(invoke('video.trim', { ...source(data), startMs: Number(field(data, 'start')), endMs: Number(field(data, 'end')) })),
    transcode: (data: FormData) => {
      const preset = field(data, 'preset');
      return start(invoke('video.transcode', { ...source(data), ...(preset ? { preset } : {}) }));
    },
    concat: (data: FormData) => start(invoke('video.concat', { id: crypto.randomUUID(), assetIds: [field(data, 'first'), field(data, 'second')] })),
    cancel: () => invoke('video.job.cancel', { id: selected }),
  };
}
const source = (data: FormData) => ({ id: crypto.randomUUID(), assetId: field(data, 'assetId') });

export function useJobEvents(required: { api: Session['api']; selected?: string; setLive(value: Job): void; refresh(): void }) {
  const { api, selected, setLive, refresh } = required;
  useEffect(() => {
    if (!selected) return;
    const abort = new AbortController();
    void follow({ api, selected, setLive, refresh, signal: abort.signal }).catch(() => { if (!abort.signal.aborted) refresh(); });
    return () => { abort.abort(); };
  }, [api, selected, setLive, refresh]);
}
const unfinished = (value: Job) => value.state === 'queued' || value.state === 'running';

/**
 * Reconcile a streamed job with the same job from a refreshed listing. A stream can end without a final event
 * (an error or a cancellation), so a finished listing row replaces a stale streamed running copy. A streamed
 * final event, or a different (newer) ID, is kept.
 */
export function reconcileJob(live: Job | undefined, saved: Job | undefined): Job | undefined {
  if (!live || !saved || live.id !== saved.id) return live ?? saved;
  return unfinished(live) && !unfinished(saved) ? saved : live;
}

async function follow(input: { api: Session['api']; selected: string; setLive(value: Job): void; refresh(): void; signal: AbortSignal }) {
  const update = (value: unknown) => { if (!input.signal.aborted) input.setLive(job.parse(value)); };
  const ended = await streamJob({ api: input.api, id: input.selected, signal: input.signal, onUpdate: update });
  if (ended || !input.signal.aborted) input.refresh();
}
