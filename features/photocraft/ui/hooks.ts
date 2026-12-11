import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { CanvasInspectorContext } from '@sanaa/contracts';
import type { PhotoJob } from '../contracts.js';
import { engineReady, inspectedSize, neutral, parseJob, whole, type Sliders } from './view-model.js';

/** Whether the engine is ready, read once per mount without refreshing Studio; `undefined` while checking. */
export function useEngineReady(read: CanvasInspectorContext['read']) {
  const [ready, setReady] = useState<boolean>();
  useEffect(() => {
    let live = true;
    void read('photo.list_commands', {}).then(value => { if (live) setReady(engineReady(value)); });
    return () => { live = false; };
  }, [read]);
  return ready;
}

/** The latest edit job, followed through Studio's job events until it ends or the panel unmounts. */
export function useJob(followJob: CanvasInspectorContext['followJob']) {
  const [job, setJob] = useState<PhotoJob>();
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const track = useCallback((value: unknown) => {
    const started = parseJob(value);
    if (!started) return;
    stop.current?.();
    setJob(started);
    stop.current = followJob('photo.job.get', started.id, update => { const next = parseJob(update); if (next) setJob(next); });
  }, [followJob]);
  return { job, track };
}

/** The EXIF-oriented size PhotoCraft reports for this image; undefined until it answers or when it refuses. */
export function useOrientedSize(read: CanvasInspectorContext['read'], assetId: string | undefined) {
  const [size, setSize] = useState<{ width: number; height: number }>();
  useEffect(() => {
    let live = true;
    setSize(undefined);
    if (!assetId) return;
    void read('photo.inspect', { assetId }).then(value => { if (live) setSize(inspectedSize(value)); });
    return () => { live = false; };
  }, [read, assetId]);
  return size;
}

/** Slider state for the local preview. It resets when another image is selected. */
export function useSliders(assetId: string | undefined) {
  const [sliders, setSliders] = useState<Sliders>(neutral);
  useEffect(() => { setSliders(neutral); }, [assetId]);
  const slide = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = event.currentTarget;
    setSliders(current => ({ ...current, [name]: Number(value) }));
  }, []);
  const reset = useCallback(() => setSliders(neutral), []);
  return { sliders, slide, reset };
}

/** Everything the Adjust panel does. Each edit runs as the owner and saves a new Library image. */
export function usePhotoPanel(context: CanvasInspectorContext) {
  const assetId = context.selectedImage?.assetId;
  const ready = useEngineReady(context.read);
  const { job, track } = useJob(context.followJob);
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
  return { ready, job, sliders, slide, reset, apply, crop, resize, exportCopy, cancel, oriented };
}

function submitted(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return new FormData(event.currentTarget);
}
