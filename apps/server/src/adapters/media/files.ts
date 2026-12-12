import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fontBytesLimit, mediaKindOf, rasterMime, Refusal, type Asset, type Probe } from '@sanaa/contracts';
import sharp from 'sharp';
import { mimeType, signatureBytes } from './signatures.js';

export const maxRenderBytes = 512 * 1024 * 1024;
export const maxMediaBytes = 64 * 1024 * 1024;
export const maxDocumentBytes = 256 * 1024 * 1024;

export function mediaLimit(mime: Asset['mime']) {
  const kind = mediaKindOf(mime);
  return kind === 'image' || kind === 'video' ? maxMediaBytes : maxDocumentBytes;
}

export function mediaSizeRefusal(limit: number) {
  return new Refusal('invalid_input', 'The file exceeds the ' + limit / 1024 ** 2 + ' MiB local media limit.');
}

export async function inspectMedia(path: string, overrideLimit?: number) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((error: NodeJS.ErrnoException) => {
    if (['ELOOP', 'EMLINK', 'EISDIR'].includes(error.code ?? '')) throw new Refusal('invalid_input', 'Choose a regular media file.');
    throw error;
  });
  try {
    const entry = await file.stat();
    if (!entry.isFile()) throw new Refusal('invalid_input', 'Choose a regular media file.');
    const header = Buffer.alloc(signatureBytes);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    const mime = mimeType(header.subarray(0, bytesRead));
    const { size } = entry;
    const limit = overrideLimit ?? mediaLimit(mime);
    if (size > limit) throw mediaSizeRefusal(limit);
    return { mime, bytes: size };
  } finally { await file.close(); }
}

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

async function sealFile(required: { path: string; blobs: string; knownProbe?: Probe; kind?: 'render' | 'srt' }) {
  const { path, blobs, knownProbe } = required;
  const metadata = required.kind === 'srt' ? { mime: 'application/x-subrip' as const, bytes: (await stat(path)).size }
    : await inspectMedia(path, required.kind === 'render' ? maxRenderBytes : undefined);
  const probe = knownProbe ?? (rasterMime.safeParse(metadata.mime).success ? await imageMetadata(path) : {});
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  const blob = digest.digest('hex');
  const destination = join(blobs, blob);
  // A digest collision is the only way same-name bytes can differ.
  const temporary = join(blobs, '.' + randomUUID());
  try {
    await copyFile(path, temporary);
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
  return { ...metadata, probe, blob };
}

export async function createMediaFiles(root: string) {
  const blobs = join(root, 'blobs');
  const uploads = join(root, 'uploads');
  await mkdir(blobs, { recursive: true, mode: 0o700 });
  // Staged references belong to this process, never to an independent client session.
  await rm(uploads, { recursive: true, force: true });
  await mkdir(uploads, { recursive: true, mode: 0o700 });
  const leases = new Map<string, { timer: ReturnType<typeof setTimeout>; kind: 'media' | 'font' }>();
  const seal = (path: string, knownProbe?: Probe) => sealFile({ path, blobs, knownProbe });
  const staged = (id: string, kind: 'media' | 'font') => {
    if (leases.get(id)?.kind !== kind) throw new Refusal('not_found', 'This upload has expired. Select the file again.');
    return join(uploads, id);
  };
  return {
    seal,
    sealRender: (path: string, knownProbe?: Probe) => sealFile({ path, blobs, knownProbe, kind: 'render' }),
    sealSidecar: (path: string) => sealFile({ path, blobs, kind: 'srt' }),
    async stage(bytes: Buffer, { kind = 'media' }: { kind?: 'media' | 'font' } = {}) {
      if (leases.size >= 12) throw new Refusal('busy', 'Too many uploads are staged. Try again shortly.');
      validateUpload(bytes, kind);
      const id = randomUUID();
      const path = join(uploads, id);
      await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
      const timer = setTimeout(() => { leases.delete(id); void rm(path, { force: true }).catch(() => undefined); }, 300_000);
      timer.unref();
      leases.set(id, { timer, kind });
      return { uploadId: id };
    },
    async accept(uploadId: string) { return seal(staged(uploadId, 'media')); },
    async readFont(uploadId: string) { return readFile(staged(uploadId, 'font')); },
    async release(id: string) {
      clearTimeout(leases.get(id)?.timer);
      leases.delete(id);
      await rm(join(uploads, id), { force: true });
    },
    locate(asset: Asset) { return { path: join(blobs, asset.blob), mime: asset.mime, bytes: asset.bytes }; },
    async close() {
      for (const { timer } of leases.values()) clearTimeout(timer);
      await rm(uploads, { recursive: true, force: true });
    },
  };
}

function validateUpload(bytes: Buffer, kind: 'media' | 'font') {
  if (kind === 'font') {
    if (bytes.length < 12 || bytes.length > fontBytesLimit) throw new Refusal('invalid_input', 'Choose a font file under 32 MiB.');
    return;
  }
  const limit = mediaLimit(mimeType(bytes));
  if (bytes.length > limit) throw mediaSizeRefusal(limit);
}
