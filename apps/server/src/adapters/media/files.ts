import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fontBytesLimit, mediaKindOf, maxMediaBytes, mediaByteLimit, Refusal, type Asset, type Probe } from '@sanaa/contracts';
import sharp from 'sharp';
import { fileLimit, inspectHandle, openMediaFile } from './inspect.js';
import { projectEngine } from './projects.js';
import { mimeType, signatureBytes } from './signatures.js';
import { svgDimensions, svgRoot } from './svg.js';

export { maxMediaBytes };
export const maxRenderBytes = 512 * 1024 ** 2;
type SealOptions = { name?: string; knownProbe?: Probe; kind?: 'render' | 'srt' };
type AudioProbe = (input: { path: string; mime: Asset['mime'] }) => Promise<Probe | undefined>;
type MediaOptions = { probeAudio?: AudioProbe; probePdf?(path: string): Promise<Probe | undefined> };

async function imageMetadata(path: string): Promise<Probe> {
  try {
    const { autoOrient } = await sharp(path, { limitInputPixels: 32_000_000 }).metadata();
    const { width, height } = autoOrient;
    if (width <= 0 || height <= 0) throw new Refusal('invalid_input', 'This image has no usable dimensions.');
    return { width, height };
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal('invalid_input', 'This image could not be read. Choose a valid supported image.');
  }
}

async function probeFile(input: { media: Awaited<ReturnType<typeof inspectHandle>>; path: string } & MediaOptions): Promise<Probe> {
  const { media, path } = input;
  if (media.kind === 'image') return imageMetadata(path);
  if (media.kind === 'vector') return svgDimensions(svgRoot(media.header));
  if (media.kind === 'audio') return await input.probeAudio?.({ path, mime: media.mime }) ?? {};
  if (media.mime === 'application/pdf') return await input.probePdf?.(path) ?? {};
  return {};
}

/** Hash the same bytes that are copied, from the file handle whose type and size we checked. */
async function copyAndHash(file: FileHandle, input: { temporary: string; bytes: number }) {
  const digest = createHash('sha256');
  let copied = 0;
  await pipeline(file.createReadStream({ start: 0, end: input.bytes, autoClose: false }), async function* (chunks) {
    for await (const chunk of chunks) {
      copied += chunk.length;
      digest.update(chunk);
      yield chunk;
    }
  }, createWriteStream(input.temporary, { flags: 'wx', mode: 0o600 }));
  if (copied !== input.bytes) throw new Refusal('invalid_input', 'The file changed while it was being saved. Try again.');
  return digest.digest('hex');
}

async function sealFile(required: SealOptions & MediaOptions & { path: string; blobs: string }) {
  const { path, blobs, knownProbe, name } = required;
  const temporary = join(blobs, '.' + randomUUID());
  const file = await openMediaFile(path);
  try {
    const media = await inspectHandle(file, {
      name: name ?? path, limit: required.kind === 'render' ? maxRenderBytes : undefined, sidecar: required.kind === 'srt',
    });
    const { mime, bytes } = media;
    const blob = await copyAndHash(file, { temporary, bytes });
    const probe = knownProbe ?? await probeFile({ ...required, media, path: temporary });
    await rename(temporary, join(blobs, blob));
    const engine = mime === 'application/x-craft-project' ? projectEngine(media.header, name ?? path) : undefined;
    return { file: { mime, bytes, probe, blob }, project: engine ? { engine, originalExtension: extname(name ?? path) } : undefined };
  } finally {
    await file.close();
    await rm(temporary, { force: true });
  }
}

type UploadKind = 'media' | 'font';
type UploadOptions = { kind?: UploadKind; name?: string };
type Upload = Buffer | AsyncIterable<Buffer>;

/** Classify the prefix before writing the rest of an HTTP upload, and use the limit for that signature. */
async function* mediaChunks(input: AsyncIterable<Buffer>, name?: string) {
  const header = Buffer.alloc(signatureBytes);
  let filled = 0;
  let total = 0;
  let limit: number | undefined;
  for await (const chunk of input) {
    if (limit === undefined) {
      filled += chunk.copy(header, filled, 0, signatureBytes - filled);
      if (filled === signatureBytes) limit = mediaByteLimit(mediaKindOf(mimeType(header, name)));
    }
    total += chunk.length;
    if (limit !== undefined && total > limit) throw fileLimit(limit);
    yield chunk;
  }
  if (limit === undefined) mimeType(header.subarray(0, filled), name);
}

async function writeUpload(path: string, input: Upload, { kind, name }: UploadOptions) {
  if (kind === 'font') {
    if (!Buffer.isBuffer(input) || input.length < 12 || input.length > fontBytesLimit) {
      throw new Refusal('invalid_input', 'Choose a font file under 32 MiB.');
    }
  } else if (Buffer.isBuffer(input)) {
    const limit = mediaByteLimit(mediaKindOf(mimeType(input.subarray(0, signatureBytes), name)));
    if (input.length > limit) throw fileLimit(limit);
  }
  await writeFile(path, Buffer.isBuffer(input) ? input : mediaChunks(input, name), { flag: 'wx', mode: 0o600 });
  if (kind !== 'font') await checkUploadedDocument(path, name);
}

async function checkUploadedDocument(path: string, name?: string) {
  const file = await openMediaFile(path);
  try { await inspectHandle(file, { name }); }
  finally { await file.close(); }
}

export async function createMediaFiles(root: string, options: MediaOptions = {}) {
  const blobs = join(root, 'blobs');
  const uploads = join(root, 'uploads');
  await mkdir(blobs, { recursive: true, mode: 0o700 });
  // Staged references belong to this process, never to an independent client session.
  await rm(uploads, { recursive: true, force: true });
  await mkdir(uploads, { recursive: true, mode: 0o700 });
  const leases = uploadLeases(uploads);
  return {
    seal: async (path: string, knownProbe?: Probe, name?: string) => (await sealFile({ path, blobs, knownProbe, name, ...options })).file,
    sealRender: async (path: string, knownProbe?: Probe) => (await sealFile({ path, blobs, knownProbe, kind: 'render' })).file,
    sealSidecar: async (path: string) => (await sealFile({ path, blobs, kind: 'srt' })).file,
    stage: leases.stage,
    release: leases.release,
    close: leases.close,
    async accept(uploadId: string) {
      const { path, name } = leases.staged(uploadId, 'media');
      const { project, file } = await sealFile({ path, name, blobs, ...options });
      return { ...file, provenance: project ? { sourceIds: [], operation: 'asset.import', params: project } : null };
    },
    async readFont(uploadId: string) { return readFile(leases.staged(uploadId, 'font').path); },
    locate(asset: Asset) { return { path: join(blobs, asset.blob), mime: asset.mime, bytes: asset.bytes }; },
  };
}

function uploadLeases(uploads: string) {
  const leases = new Map<string, { timer: ReturnType<typeof setTimeout>; kind: UploadKind; name?: string }>();
  let staging = 0;
  const release = async (id: string) => {
    clearTimeout(leases.get(id)?.timer);
    leases.delete(id);
    await rm(join(uploads, id), { force: true });
  };
  return {
    async stage(input: Upload, { kind = 'media', name }: UploadOptions = {}) {
      if (leases.size + staging >= 12) throw new Refusal('busy', 'Too many uploads are staged. Try again shortly.');
      const id = randomUUID();
      staging++;
      try {
        await writeUpload(join(uploads, id), input, { kind, name });
        const timer = setTimeout(() => { void release(id).catch(() => undefined); }, 300_000);
        timer.unref();
        leases.set(id, { timer, kind, name });
        return { uploadId: id };
      } catch (error) {
        await release(id).catch(() => undefined);
        throw error;
      } finally { staging--; }
    },
    staged(id: string, kind: UploadKind) {
      const lease = leases.get(id);
      if (lease?.kind !== kind) throw new Refusal('not_found', 'This upload has expired. Select the file again.');
      return { path: join(uploads, id), name: lease.name };
    },
    release,
    async close() {
      for (const { timer } of leases.values()) clearTimeout(timer);
      await rm(uploads, { recursive: true, force: true });
    },
  };
}
