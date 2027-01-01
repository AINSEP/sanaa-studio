import { useCallback, useState } from 'react';
import { craftFinalStates, craftJob, isNativeCraftAsset, type Asset, type ModuleViewHost } from '@sanaa/contracts';
import { z } from 'zod';
import { useFollowJob } from '../../shared/job-follower.js';
import { newerJob } from '../../shared/job-events.js';
import { useCraftAssets } from '../craft-workspace.js';

const inspection = z.object({ text: z.string() });
const jobValue = craftJob.loose();

export type DocumentActions = ReturnType<typeof craftActions>;

export function craftActions(host: ModuleViewHost, engine: 'figcraft' | 'designcraft') {
  const cancelTool = engine === 'figcraft' ? 'fig.job.cancel' : 'design.job.cancel';
  const cancel = (id: string) => host.invoke(cancelTool, { id });
  if (engine === 'figcraft') return {
    cancel,
    inspect: (assetId: string) => host.read('fig.inspect', { assetId }),
    exportPdf: (assetId: string) => host.invoke('fig.export', { assetId, id: crypto.randomUUID(), format: 'pdf' }),
    jobTool: 'fig.job.get',
  };
  return {
    cancel,
    inspect: (assetId: string) => host.read('design.inspect', { assetId }),
    exportPdf: (assetId: string) => host.invoke('design.export', { assetId, id: crypto.randomUUID(), format: 'pdf' }),
    jobTool: 'design.job.get',
  };
}

export function useCraftDocuments(read: ModuleViewHost['read'], formats: Readonly<Record<string, string>>, engine: string) {
  const accepts = useCallback((item: Asset) => isCraftPageAsset(item, { formats, engine }), [formats, engine]);
  return useCraftAssets(read, undefined, { accepts, kind: 'project' });
}

export function isCraftPageAsset(item: Pick<Asset, 'mime' | 'name' | 'provenance'>, { formats, engine }: { formats: Readonly<Record<string, string>>; engine: string }) {
  if (item.mime === 'application/json') return engine === 'figcraft' && item.provenance?.operation === 'fig.convert';
  return Object.hasOwn(formats, item.mime) || isNativeCraftAsset(item, engine);
}

export function useCraftActions(actions: DocumentActions, follow: ModuleViewHost['followJob']) {
  const [assetId, setAssetId] = useState('');
  const [text, setText] = useState<string>();
  const [job, setJob] = useState<z.output<typeof jobValue>>();
  const [waiting, setWaiting] = useState(false);
  const running = job !== undefined && !craftFinalStates.includes(job.state);
  const monitoring = useFollowJob({ follow, tool: actions.jobTool, id: running ? job.id : undefined, seed: job, onUpdate: update => {
    const parsed = jobValue.safeParse(update).data;
    if (parsed) setJob(current => current?.id === parsed.id ? newerJob(current, parsed) : current);
  } });
  const busy = waiting || running;
  const select = (value: string) => {
    setAssetId(value);
    setText(undefined);
    setJob(undefined);
  };
  const inspect = async () => {
    setWaiting(true);
    try { setText(inspection.safeParse(await actions.inspect(assetId)).data?.text); }
    finally { setWaiting(false); }
  };
  const exportPdf = async () => {
    setWaiting(true);
    try {
      const queued = jobValue.safeParse(await actions.exportPdf(assetId)).data;
      if (queued) setJob(queued);
    } finally { setWaiting(false); }
  };
  const cancel = () => cancelExport({ job, running, actions, setJob, setWaiting });
  return { monitoring, assetId, select, text, job, waiting, running, busy, inspect, exportPdf, cancel };
}


type Job = z.output<typeof jobValue>;
async function cancelExport({ job, running, actions, setWaiting, setJob }: {
  job?: Job; running: boolean; actions: DocumentActions;
  setWaiting(waiting: boolean): void; setJob(update: (current?: Job) => Job | undefined): void;
}) {
  if (!running || !job) return;
  setWaiting(true);
  try {
    const stopped = jobValue.safeParse(await actions.cancel(job.id)).data;
    if (stopped && craftFinalStates.includes(stopped.state)) {
      setJob(current => current?.id === stopped.id ? newerJob(current, stopped) : current);
    }
  } finally { setWaiting(false); }
}
