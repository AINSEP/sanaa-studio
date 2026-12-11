import type { SelectedImage } from '@sanaa/contracts';
import { commandList, photoJob, type PhotoJob } from '../contracts.js';
import type { PhotoCopy } from './copy.js';

export type Sliders = { brightness: number; contrast: number; saturation: number };
export const neutral: Sliders = { brightness: 0, contrast: 0, saturation: 0 };
export const sliderRanges: Readonly<Record<keyof Sliders, readonly [number, number]>> = {
  brightness: [-100, 100], contrast: [-50, 100], saturation: [-100, 100],
};

/** A local CSS preview of the sliders. It approximates the engine and never calls it. */
export function previewFilter(sliders: Sliders) {
  const scale = (value: number) => (1 + value / 100).toFixed(2);
  return 'brightness(' + scale(sliders.brightness) + ') contrast(' + scale(sliders.contrast) + ') saturate(' + scale(sliders.saturation) + ')';
}

export const changed = (sliders: Sliders) => sliders.brightness !== 0 || sliders.contrast !== 0 || sliders.saturation !== 0;

/** Engine readiness from `photo.list_commands`. A refusal or an unexpected value counts as not ready. */
export function engineReady(value: unknown) {
  const parsed = commandList.safeParse(value);
  return parsed.success && parsed.data.status.ready;
}

export function parseJob(value: unknown): PhotoJob | undefined {
  const parsed = photoJob.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** The size photo.inspect reported, when the value has a usable width and height. */
export function inspectedSize(value: unknown): { width: number; height: number } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const width = Reflect.get(value, 'width');
  const height = Reflect.get(value, 'height');
  return typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0 ? { width, height } : undefined;
}

/** Form defaults: the engine's oriented size when known, else the Library's stored probe. */
export function editSize(stored: { width?: number; height?: number }, inspected?: { width: number; height: number }) {
  return inspected ?? { width: stored.width, height: stored.height };
}

/**
 * Why the panel's actions are off, or `undefined` when an edit can run. The order matters: a missing selection or
 * asset is explained before the engine, and a running edit blocks another.
 */
export function blocked(required: { image?: SelectedImage; ready?: boolean; job?: PhotoJob; copy: PhotoCopy }) {
  const { image, ready, job, copy } = required;
  if (!image) return copy.noImage;
  if (image.missing) return copy.missing;
  if (ready === undefined) return copy.checking;
  if (!ready) return copy.unavailable;
  if (job && ['queued', 'running'].includes(job.state)) return copy.running;
  return undefined;
}

/** The job as Jini's progress card shows it; the card takes a percentage. */
export function progressData(job: PhotoJob, copy: PhotoCopy) {
  const status = job.state === 'succeeded' ? 'succeeded' as const : job.state === 'queued' ? 'pending' as const : job.state === 'running' ? 'running' as const : 'failed' as const;
  return {
    id: job.id, status, title: jobTitle(job, copy), detail: jobDetail(job, copy),
    progress: job.progress === null ? 'indeterminate' as const : Math.round(job.progress * 100), steps: [],
  };
}

function jobDetail(job: PhotoJob, copy: PhotoCopy) {
  if (!job.errorId) return job.message ?? undefined;
  return [job.message, copy.errorReference, job.errorId].filter(Boolean).join(' ');
}

function jobTitle(job: PhotoJob, copy: PhotoCopy) {
  if (job.state === 'succeeded') return copy.done;
  if (job.state === 'cancelled') return copy.cancelled;
  if (job.state === 'failed') return copy.failed;
  return copy.running;
}

/** Read a whole-number field from a submitted form, or `undefined` when it is empty or not a number. */
export function whole(data: FormData, name: string) {
  const raw = data.get(name);
  const value = typeof raw === 'string' && raw.trim() ? Number(raw) : Number.NaN;
  return Number.isInteger(value) ? value : undefined;
}
