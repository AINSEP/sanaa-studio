import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { CanvasInspectorContext, MonitoringError } from '@sanaa/contracts';
import type { EditDraft } from './EditForms.js';
import type { PhotoJob } from '../contracts.js';
import { engineReady, inspectedSize, neutral, parseJob, whole, type Sliders } from './view-model.js';

/** Whether the engine is ready, read once per mount without refreshing Studio; `undefined` while checking. */
function useEngineReady(read: CanvasInspectorContext['read']) {
  const [ready, setReady] = useState<boolean>();
  useEffect(() => {
    let live = true;
    void read('photo.list_commands', {}).then(value => { if (live) setReady(engineReady(value)); });
    return () => { live = false; };
  }, [read]);
  return ready;
}

/** The latest edit job, followed through Studio's job events until it ends or the panel unmounts. */
function useJob(followJob: CanvasInspectorContext['followJob']) {
  const [job, setJob] = useState<PhotoJob>();
  const [monitoring, setMonitoring] = useState<MonitoringError>();
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const track = useCallback((value: unknown) => {
    const started = parseJob(value);
    if (!started) return;
    stop.current?.();
    setMonitoring(undefined);
    setJob(started);
    stop.current = followJob('photo.job.get', started, update => { setMonitoring(undefined); const next = parseJob(update); if (next) setJob(next); }, setMonitoring);
  }, [followJob]);
  return { job, monitoring, track };
}

/** The EXIF-oriented size PhotoCraft reports for this image; undefined until it answers or when it refuses. */
function useOrientedSize(read: CanvasInspectorContext['read'], assetId: string | undefined) {
  const [inspection, setInspection] = useState<{ read: typeof read; assetId?: string; size?: ReturnType<typeof inspectedSize> }>({ read, assetId });
  const sameImage = inspection.read === read && inspection.assetId === assetId;
  if (!sameImage) setInspection({ read, assetId });
  useEffect(() => {
    if (!assetId) return;
    let live = true;
    void read('photo.inspect', { assetId }).then(value => {
      if (live) setInspection({ read, assetId, size: inspectedSize(value) });
    });
    return () => { live = false; };
  }, [read, assetId]);
  return sameImage ? inspection.size : undefined;
}

/** Slider state for the local preview. It resets when another image is selected. */
function useSliders(assetId: string | undefined) {
  const [stored, setSliders] = useState({ assetId, values: neutral });
  if (stored.assetId !== assetId) setSliders({ assetId, values: neutral });
  const slide = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.currentTarget;
    setSliders(current => ({ ...current, values: { ...current.values, [name]: Number(value) } }));
  }, []);
  const reset = useCallback(() => setSliders(current => ({ ...current, values: neutral })), []);
  const sliders: Sliders = stored.assetId === assetId ? stored.values : neutral;
  return { sliders, slide, reset };
}

type AssetDraft = { assetId: string | undefined; values: EditDraft };

export function draftForAsset(draft: AssetDraft, assetId: string | undefined): AssetDraft {
  return draft.assetId === assetId ? draft : { assetId, values: {} };
}

function useEditDraft(assetId: string | undefined) {
  const [stored, setDraft] = useState<AssetDraft>({ assetId, values: {} });
  const [cropError, setCropError] = useState(false);
  const draft = draftForAsset(stored, assetId);
  if (draft !== stored) {
    setDraft(draft);
    setCropError(false);
  }
  const change = (kind: keyof EditDraft, name: 'x' | 'y' | 'width' | 'height', value: string) => {
    if (kind === 'crop') setCropError(false);
    setDraft(current => ({ assetId, values: { ...current.values, [kind]: { ...current.values[kind], [name]: value } } }));
  };
  return { values: draft.values, change, cropError, setCropError };
}

/** Everything the Adjust panel does. Each edit runs as the owner and saves a new Library image. */
export function usePhotoPanel(context: CanvasInspectorContext) {
  const assetId = context.selectedImage?.assetId;
  const draft = useEditDraft(assetId);
  const ready = useEngineReady(context.read);
  const { job, monitoring, track } = useJob(context.followJob);
  const { sliders, slide, reset } = useSliders(assetId);
  const oriented = useOrientedSize(context.read, context.selectedImage?.missing ? undefined : assetId);
  const target = () => ({ id: crypto.randomUUID(), assetId });
  const apply = () => { void context.invoke('photo.adjust', { ...target(), ...sliders }).then(track); };
  const crop = (event: FormEvent<HTMLFormElement>) => {
    const data = submitted(event);
    void context.invoke('photo.crop', { ...target(), x: whole(data, 'x'), y: whole(data, 'y'), width: whole(data, 'width'), height: whole(data, 'height') }).then(track);
  };
  const resize = (event: FormEvent<HTMLFormElement>) => {
    const data = submitted(event);
    void context.invoke('photo.resize', { ...target(), width: whole(data, 'width'), height: whole(data, 'height') }).then(track);
  };
  const exportCopy = (event: FormEvent<HTMLFormElement>) => {
    const data = submitted(event);
    void context.invoke('photo.export', { ...target(), format: data.get('format'), quality: whole(data, 'quality') }).then(track);
  };
  const cancel = () => { if (job) void context.invoke('photo.job.cancel', { id: job.id }).then(track); };
  return { ready, job, monitoring, retryMonitoring: () => track(job), sliders, slide, reset, apply, crop, resize, exportCopy, cancel, oriented, draft };
}

function submitted(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}
