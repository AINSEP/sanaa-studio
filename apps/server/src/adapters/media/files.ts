import { studioLimits } from '@sanaa/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { craftRasterLimits, fontBytesLimit, maxMediaBytes, Refusal, type Asset, type Probe } from '@sanaa/contracts';
import sharp from 'sharp';
import { fileLimit, inspectHandle, openMediaFile, uploadByteLimit } from './inspect.js';
import { projectEngine } from './projects.js';
import { mimeType, signatureBytes } from './signatures.js';
import { checkZipDocument, zipDocument } from './zip-documents.js';
import { svgDimensions, svgRoot } from './svg.js';
import { ensureSpace } from './disk.js';

export { maxMediaBytes };
export const maxRenderBytes = studioLimits.renderBytes;
type SealOptions = { checkBlob?(blob: string): void; allowedContentTypes?: ReadonlySet<string>; name?: string; knownProbe?: Probe; kind?: 'render' | 'srt' };
type MediaOptions = {
  probeMedia?(input: { path: string; mime: Asset['mime']; kind: 'audio' | 'video' }): Promise<Probe>;
  probePdf?(path: string): Promise<Probe | undefined>;
};

async function imageMetadata(path: string): Promise<Probe> {
  try {
    const { autoOrient } = await sharp(path, { limitInputPixels: craftRasterLimits.pixels }).metadata();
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
  if (media.kind === 'audio' || media.kind === 'video') return await input.probeMedia?.({ path, mime: media.mime, kind: media.kind }) ?? {};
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
    // On disk before it gets its name: a power cut must not leave a Library item with an empty or partial file.
  }, createWriteStream(input.temporary, { flags: 'wx', mode: 0o600, flush: true }));
  if (copied !== input.bytes) throw new Refusal('invalid_input', 'The file changed while it was being saved. Try again.');
  return digest.digest('hex');
}

/** Blobs are content addressed, so a complete one is kept. Windows can refuse to rename over a file that is open. */
async function keepBlob(temporary: string, blob: { path: string; bytes: number }) {
  const stored = await stat(blob.path).catch(() => undefined);
  if (stored?.isFile() && stored.size === blob.bytes) return;
  await rename(temporary, blob.path);
}

/** A module's own project file, by the engine that opens it. */
function craftProject({ mime, header }: Awaited<ReturnType<typeof inspectHandle>>, name: string) {
  const engine = mime === 'application/x-craft-project' ? projectEngine(header, name) : undefined;
  return engine ? { engine, originalExtension: extname(name) } : undefined;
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
    if (required.allowedContentTypes && !required.allowedContentTypes.has(mime)) throw new Refusal('invalid_input', 'Unsupported media type.');
    await ensureSpace(blobs, bytes);
    const blob = await copyAndHash(file, { temporary, bytes });
    required.checkBlob?.(blob);
    const probe = knownProbe ?? await probeFile({ ...required, media, path: temporary });
    await keepBlob(temporary, { path: join(blobs, blob), bytes });
    return { file: { mime, bytes, probe, blob }, project: craftProject(media, name ?? path) };
  } finally {
    await file.close();
    await rm(temporary, { force: true });
  }
}

type UploadKind = 'media' | 'font';
type UploadOptions = { kind?: UploadKind; name?: string; declaredBytes?: number };
type Upload = Buffer | AsyncIterable<Buffer>;

/** How much of an upload is written between two looks at the free disk space. */
const spaceCheckBytes = 64 * 1024 ** 2;
type UploadSignature = { directory: string; name?: string; declaredBytes?: number; checked?: { mime: Asset['mime']; header: Buffer; limit: number } };

function classifyUpload(header: Buffer, signature: UploadSignature) {
  const mime = mimeType(header, signature.name);
  signature.checked = { mime, header, limit: uploadByteLimit(mime) };
  return signature.checked;
}

function spaceWatch(directory: string) {
  let checked = 0;
  return async (written: number) => {
    if (written - checked < spaceCheckBytes) return;
    checked = written;
    await ensureSpace(directory);
  };
}

/** Classify the prefix before writing the rest of an HTTP upload, and use the limit for that signature. */
async function* mediaChunks(input: AsyncIterable<Buffer>, signature: UploadSignature) {
  const header = Buffer.alloc(signatureBytes);
  let filled = 0;
  let total = 0;
  const room = spaceWatch(signature.directory);
  await ensureSpace(signature.directory);
  for await (const chunk of input) {
    if (!signature.checked) {
      filled += chunk.copy(header, filled, 0, signatureBytes - filled);
      if (filled === signatureBytes) classifyUpload(header, signature);
    }
    const media = signature.checked;
    total += chunk.length;
    if (media && (total > media.limit || (signature.declaredBytes ?? 0) > media.limit)) throw fileLimit(media.limit, media.mime);
    await room(total);
    yield chunk;
  }
  if (!signature.checked) classifyUpload(header.subarray(0, filled), signature);
}

async function writeUpload(path: string, input: Upload, { kind, name, declaredBytes }: UploadOptions) {
  if (kind === 'font') return writeFontUpload(path, input);
  const signature: UploadSignature = { directory: dirname(path), name, declaredBytes };
  if (Buffer.isBuffer(input)) {
    const { mime, limit } = classifyUpload(input.subarray(0, signatureBytes), signature);
    if (input.length > limit) throw fileLimit(limit, mime);
  }
  await writeFile(path, Buffer.isBuffer(input) ? input : mediaChunks(input, signature), { flag: 'wx', mode: 0o600 });
  const checked = signature.checked;
  if (checked && zipDocument(checked.mime, checked.header)) await checkUploadedArchive(path, checked.mime);
}

async function writeFontUpload(path: string, input: Upload): Promise<void> {
  if (!Buffer.isBuffer(input) || input.length < 12 || input.length > fontBytesLimit) {
    throw new Refusal('invalid_input', 'Choose a font file under 256 MiB.');
  }
  await writeFile(path, input, { flag: 'wx', mode: 0o600 });
}

async function checkUploadedArchive(path: string, mime: Parameters<typeof checkZipDocument>[1]['mime']) {
  const file = await openMediaFile(path);
  try { await checkZipDocument(file, { bytes: (await file.stat()).size, mime }); }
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
    async accept(uploadId: string, allowedContentTypes?: ReadonlySet<string>, checkBlob?: SealOptions['checkBlob']) {
      const { path, name } = leases.staged(uploadId, 'media');
      const { project, file } = await sealFile({ path, name, blobs, allowedContentTypes, checkBlob, ...options });
      return { ...file, provenance: project ? { sourceIds: [], operation: 'asset.import', params: project } : null };
    },
    async readFont(uploadId: string) { return readFile(leases.staged(uploadId, 'font').path); },
    locate(asset: Asset) { return { path: join(blobs, asset.blob), mime: asset.mime, bytes: asset.bytes }; },
  };
}

function uploadLeases(uploads: string) {
  const leases = new Map<string, { timer: ReturnType<typeof setTimeout>; kind: UploadKind; name?: string }>();
  const release = async (id: string) => {
    const lease = leases.get(id);
    if (!lease) return;
    clearTimeout(lease.timer);
    leases.delete(id);
    await rm(join(uploads, id), { force: true });
  };
  return {
    async stage(input: Upload, { kind = 'media', name, declaredBytes }: UploadOptions = {}) {
      const id = randomUUID();
      try {
        await writeUpload(join(uploads, id), input, { kind, name, declaredBytes });
        const timer = setTimeout(() => { void release(id).catch(() => undefined); }, 300_000);
        timer.unref();
        leases.set(id, { timer, kind, name });
        return { uploadId: id };
      } catch (error) {
        await rm(join(uploads, id), { force: true }).catch(() => undefined);
        throw error;
      }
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
