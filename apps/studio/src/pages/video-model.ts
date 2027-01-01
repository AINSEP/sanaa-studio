import { useLibraryAssets } from '../shared/library-reads.js';
import { useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { ffmpegStatus, job } from '@sanaa/contracts';
import { field } from '../shared/controls.js';
import { usePageContext, type Session, useReadState } from '../shared/hooks.js';
import { useVideoJobs } from '../shared/jobs.js';

export function useVideo(session: Session, useTHook = useT) {
  const { api, stamp, invoke } = session;
  const t = useTHook();
  const [selected, setSelected] = useState<string>();
  const selectionOrder = useRef(0);
  const select = (id: string) => {
    selectionOrder.current++;
    setSelected(id);
  };
  const statusRead = useReadState({ api, stamp, id: 'media.ffmpeg.status', args: '{}', schema: ffmpegStatus }), status = statusRead.value;
  const assetsRead = useLibraryAssets({ api, stamp, kind: 'video' }), assets = assetsRead.value?.items.filter(asset => asset.mime.startsWith('video/')) ?? [];
  const { read: jobsRead, jobs, current, monitoring } = useVideoJobs(session, selected);
  usePageContext({ api, route: '/video', selected: selected ? [selected] : [], scope: { jobId: selected }, visible: [...assets, ...jobs].map(value => value.id) });
  const start = async (call: Promise<unknown>) => {
    // Starting a job and explicitly picking one both express where the user wants to look next.
    const order = ++selectionOrder.current;
    const parsed = job.safeParse(await call);
    if (parsed.success && order === selectionOrder.current) setSelected(parsed.data.id);
  };
  return { failures: [statusRead, assetsRead, jobsRead],
    t, status, assets, jobs, current, monitoring, select, refresh: session.refresh,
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
