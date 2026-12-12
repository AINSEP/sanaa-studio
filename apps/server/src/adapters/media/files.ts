import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fontBytesLimit, Refusal, type Asset, type Probe } from '@sanaa/contracts';
import sharp from 'sharp';

export const maxRenderBytes = 512 * 1024 * 1024;
export const maxMediaBytes = 64 * 1024 * 1024;
const prefix = (bytes: Buffer, start: number, end: number) => bytes.toString('ascii', start, end);
function mimeType(bytes: Buffer): Asset['mime'] {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (prefix(bytes, 0, 4) === 'RIFF' && prefix(bytes, 8, 12) === 'WEBP') return 'image/webp';
  if (prefix(bytes, 4, 8) === 'ftyp') return prefix(bytes, 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  if (bytes.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex'))) return 'video/webm';
  throw new Refusal('invalid_input', 'Choose a PNG, JPEG, WebP, MP4, MOV or WebM file.');
}

async function inspect(path: string, limit = maxMediaBytes) {
  const file = await open(path, 'r');
  const header = Buffer.alloc(24);
  try { await file.read(header, 0, header.length, 0); }
  finally { await file.close(); }
  const mime = mimeType(header);
  const { size } = await stat(path);
  if (size > limit) throw new Refusal('invalid_input', 'The file exceeds the ' + limit / 1024 ** 2 + ' MiB local media limit.');
  return { mime, bytes: size };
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
    : await inspect(path, required.kind === 'render' ? maxRenderBytes : maxMediaBytes);
  const probe = knownProbe ?? (metadata.mime.startsWith('image/') ? await imageMetadata(path) : {});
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
      if (kind === 'media') mimeType(bytes);
      else if (bytes.length < 12 || bytes.length > fontBytesLimit) throw new Refusal('invalid_input', 'Choose a font file under 32 MiB.');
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
