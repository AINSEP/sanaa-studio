import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, rm, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pptxMime, psdMime, type Asset } from '@sanaa/contracts';
import { metadataNotice } from '@sanaa/craft/metadata';
import { locationSafeCopy } from '../images/filing.js';
import { inspectHandle, inspectMedia, openMediaFile } from '../media/inspect.js';

export type MetadataOutcome = { path: string; notice?: string; dispose(): Promise<void> };
export type MetadataCleaner = (input: { source: string; output: string; directory: string; mime: Asset['mime'] }) => Promise<string>;
export type MetadataCleaners = Partial<Record<'pdf' | 'audio' | 'svg' | 'video' | 'psd' | 'pptx', MetadataCleaner>>;
type Filing = { path: string; name?: string; directory: string; keepLocation?: boolean; stripMetadata: boolean };
type Media = Awaited<ReturnType<typeof inspectHandle>>;

export function createPrivateMetadata(cleaners: MetadataCleaners) {
  return async (input: Filing): Promise<MetadataOutcome> => {
    const file = await openMediaFile(input.path);
    try {
      const media = await inspectHandle(file, { name: input.name ?? input.path });
      const original = { path: input.path, dispose: async () => {} };
      const fallback = { ...original, notice: metadataNotice(media.mime) };
      if (media.mime === 'image/gif') return await locationSafeCopy(input);
      if (media.kind === 'image') return await locationSafeCopy(input).catch(() => fallback);
      if (!input.stripMetadata) return original;
      const cleaner = cleanerFor(media, cleaners);
      const cleaned = cleaner && await tryClean({ file, directory: input.directory, media, cleaner });
      return cleaned ?? fallback;
    } finally { await file.close(); }
  };
}

function cleanerFor({ mime, kind }: Media, cleaners: MetadataCleaners) {
  const byMime: Partial<Record<Asset['mime'], keyof MetadataCleaners>> = { 'application/pdf': 'pdf', [psdMime]: 'psd', [pptxMime]: 'pptx' };
  const byKind: Partial<Record<Media['kind'], keyof MetadataCleaners>> = { audio: 'audio', vector: 'svg', video: 'video' };
  const name = byMime[mime] ?? byKind[kind];
  return name && cleaners[name];
}

async function tryClean({ file, directory, media, cleaner }: { file: FileHandle; directory: string; media: Media; cleaner: MetadataCleaner }) {
  let work: string | undefined;
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const job = work = await mkdtemp(join(directory, 'metadata-'));
    // A presentation is told from other ZIP files by its extension.
    const extension = media.mime === pptxMime ? '.pptx' : '';
    const source = join(job, 'source' + extension);
    const output = join(job, 'clean' + extension);
    // The program receives a private copy of the bytes inspected through the no-follow handle.
    await pipeline(file.createReadStream({ start: 0, end: media.bytes, autoClose: false }), createWriteStream(source, { flags: 'wx', mode: 0o600 }));
    if ((await inspectMedia(source)).bytes !== media.bytes) throw new Error('The source changed during filing.');
    const path = await cleaner({ source, output, directory: job, mime: media.mime });
    if (path !== source && path !== output) throw new Error('The cleaner returned an unexpected path.');
    if ((await inspectMedia(path)).mime !== media.mime) throw new Error('The cleaner changed the file format.');
    return { path, dispose: () => rm(job, { recursive: true, force: true }) };
  } catch {
    if (work) await rm(work, { recursive: true, force: true }).catch(() => undefined);
    return undefined;
  }
}
