import { useCallback, useState } from 'react';
import { isNativeCraftAsset, type Asset, type ModuleViewHost } from '@sanaa/contracts';
import { z } from 'zod';
import { useCraftJob } from '../craft-job.js';
import { useCraftAssets } from '../craft-workspace.js';

const inspection = z.object({ text: z.string() });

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

export function useCraftActions(actions: DocumentActions, followJob: ModuleViewHost['followJob']) {
  const [assetId, setAssetId] = useState('');
  const [text, setText] = useState<string>();
  const [asking, setAsking] = useState(false);
  const { job, monitoring, starting, running, start, update, clear } = useCraftJob({ followJob }, actions.jobTool);
  const waiting = asking || starting;
  const ask = async (work: () => Promise<void>) => {
    setAsking(true);
    try { await work(); }
    finally { setAsking(false); }
  };
  const select = (value: string) => {
    setAssetId(value);
    setText(undefined);
    clear();
  };
  const inspect = () => ask(async () => setText(inspection.safeParse(await actions.inspect(assetId)).data?.text));
  const exportPdf = () => start(() => actions.exportPdf(assetId));
  const cancel = async () => {
    if (running && job) await ask(async () => update(await actions.cancel(job.id)));
  };
  return { monitoring, assetId, select, text, job, waiting, running, busy: waiting || running, inspect, exportPdf, cancel };
}
