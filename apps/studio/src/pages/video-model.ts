import { useEffect, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { asset, ffmpegStatus, job, type Job } from '@sanaa/contracts';
import { z } from 'zod';
import { decodeSseStream } from '@jini-ai/core/primitives';
import { field, listResponse } from '../shared/controls.js';
import { usePageContext, useRead, type Session } from '../shared/hooks.js';

const list = listResponse(asset);
const jobsSchema = z.array(job);
export function useVideo(session: Session, useTHook = useT) {
  const { api, stamp, invoke } = session;
  const t = useTHook();
  const [selected, select] = useState<string>();
  const [live, setLive] = useState<Job>();
  const status = useRead({ api, stamp, id: 'media.ffmpeg.status', args: '{}', schema: ffmpegStatus });
  const assets = useRead({ api, stamp, id: 'library.list', args: '{"kind":"video"}', schema: list })?.items.filter(asset => asset.mime.startsWith('video/')) ?? [];
  const jobs = useRead({ api, stamp, id: 'video.jobs.list', args: '{}', schema: jobsSchema }) ?? [];
  const current = live?.id === selected ? live : jobs.find(item => item.id === selected);
  usePageContext({ api, route: '/video', selected: selected ? [selected] : [], scope: { jobId: selected }, visible: [...assets, ...jobs].map(value => value.id) });
  useJobEvents({ api, selected, setLive, refresh: session.refresh });
  const start = async (call: Promise<unknown>) => {
    const parsed = job.safeParse(await call);
    if (parsed.success) select(parsed.data.id);
  };
  return {
    t, status, assets, jobs, current, select, refresh: session.refresh,
    install: () => invoke('media.ffmpeg.install', {}),
    probe: (data: FormData) => start(invoke('video.probe', source(data))),
    poster: (data: FormData) => start(invoke('video.poster', { ...source(data), atMs: Number(field(data, 'at')) })),
    trim: (data: FormData) => start(invoke('video.trim', { ...source(data), startMs: Number(field(data, 'start')), endMs: Number(field(data, 'end')) })),
    transcode: (data: FormData) => start(invoke('video.transcode', source(data))),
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
async function follow(input: { api: Session['api']; selected: string; setLive(value: Job): void; refresh(): void; signal: AbortSignal }) {
  while (!input.signal.aborted) {
    const response = await input.api.request('/api/job-events/' + input.selected, { signal: input.signal });
    if (!response.ok || !response.body) return;
    for await (const packet of decodeSseStream({ source: bodyChunks(response.body) })) {
      const value = job.parse(JSON.parse(packet.data));
      input.setLive(value);
      if (!['queued', 'running'].includes(value.state)) { input.refresh(); return; }
    }
  }
}

async function* bodyChunks(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) return;
      yield result.value;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}
