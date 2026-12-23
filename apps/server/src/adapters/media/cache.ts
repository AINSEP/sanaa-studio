import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, rename, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { id, mediaCacheKind, Refusal, type FileRef, type MediaCacheKind } from '@sanaa/contracts';
import type { MediaCache } from '@sanaa/media-library';

type CachedFile = { file: string; path: string; job: string; bytes: number; kind: MediaCacheKind };

export type MediaWorkspace = <T>(kind: MediaCacheKind, work: (directory: string) => Promise<T>) => Promise<T>;

export function createMediaCache(root: string): MediaCache & { workspace: MediaWorkspace; proxies: ReturnType<typeof cachedProxies> } {
  const active = new Set<string>();
  const leases = createFileLeases();
  const scan = (kinds: MediaCacheKind[]) => Promise.all(kinds.map(kind => filesOfKind(root, kind)));
  async function status() {
    const bytesByKind = { proxies: 0, thumbnails: 0, waveforms: 0, transcodes: 0, previews: 0 };
    let totalBytes = 0;
    for (const file of (await scan(mediaCacheKind.options)).flat()) {
      bytesByKind[file.kind] += file.bytes;
      totalBytes += file.bytes;
    }
    return { bytesByKind, totalBytes };
  }
  return {
    status, proxies: cachedProxies(root, leases),
    async clear(kind) {
      const skipped = [];
      let clearedBytes = 0;
      for (const entry of (await scan(kind === 'all' ? mediaCacheKind.options : [kind])).flat()) {
        const { file, path, job, bytes } = entry;
        if (active.has(job) || leases.inUse(path)) skipped.push({ file, bytes, kind: entry.kind });
        else if (await leases.remove(path)) clearedBytes += bytes;
      }
      return { status: await status(), clearedBytes, skipped };
    },
    async workspace(kind, work) {
      const base = join(root, kind);
      await mkdir(base, { recursive: true, mode: 0o700 });
      if (!await isDirectory(root) || !await isDirectory(base)) throw new Error('Invalid media cache directory.');
      const job = join(base, randomUUID());
      active.add(job);
      try {
        await mkdir(job, { mode: 0o700 });
        return await work(job);
      } finally {
        try { await rm(job, { recursive: true, force: true }); }
        finally { active.delete(job); }
      }
    },
  };
}

async function filesOfKind(root: string, kind: MediaCacheKind): Promise<CachedFile[]> {
  const base = join(root, kind);
  if (!await isDirectory(root) || !await isDirectory(base)) return [];
  const entries = await readdir(base).catch(missing);
  return (await Promise.all((entries || []).map(file => scanEntry({ kind, file, path: join(base, file), job: join(base, file) })))).flat();
}

async function scanEntry(entry: Omit<CachedFile, 'bytes'>): Promise<CachedFile[]> {
  const stat = await lstat(entry.path).catch(missing);
  if (!stat) return [];
  if (stat.isFile()) return [{ ...entry, bytes: stat.size }];
  if (!stat.isDirectory()) return [];
  const children = await readdir(entry.path).catch(missing);
  return (await Promise.all((children || []).map(name => scanEntry({
    ...entry, file: entry.file + '/' + name, path: join(entry.path, name),
  })))).flat();
}

async function isDirectory(path: string) {
  const stat = await lstat(path).catch(missing);
  return stat && stat.isDirectory();
}

function missing(error: NodeJS.ErrnoException): false {
  if (error.code === 'ENOENT') return false;
  throw error;
}

function cachedProxies(root: string, leases: ReturnType<typeof createFileLeases>) {
  const base = join(root, 'proxies');
  const locate = (jobId: string) => join(base, id.parse(jobId) + '.mp4');
  return {
    async store(jobId: string, draft: string) {
      await rename(draft, locate(jobId));
    },
    async read<T>(jobId: string, work: (file: FileRef) => Promise<T>) {
      const path = locate(jobId);
      return leases.read(path, async () => {
        if (!await isDirectory(root) || !await isDirectory(base)) throw missingProxy();
        const stat = await lstat(path).catch(missing);
        if (!stat || !stat.isFile()) throw missingProxy();
        return work({ path, bytes: stat.size, mime: 'video/mp4' });
      });
    },
  };
}

function missingProxy() {
  return new Refusal('not_found', 'The cached preview is missing. Generate a new proxy.');
}

function createFileLeases() {
  const readers = new Map<string, number>();
  const removing = new Set<string>();
  return {
    inUse: (path: string) => readers.has(path),
    async read<T>(path: string, work: () => Promise<T>) {
      if (removing.has(path)) throw missingProxy();
      readers.set(path, (readers.get(path) ?? 0) + 1);
      try { return await work(); }
      finally {
        const remaining = readers.get(path)! - 1;
        if (remaining) readers.set(path, remaining);
        else readers.delete(path);
      }
    },
    async remove(path: string) {
      removing.add(path);
      try { return await unlink(path).then(() => true, missing); }
      finally { removing.delete(path); }
    },
  };
}

export async function temporaryWorkspace<T>(directory: string, work: (path: string) => Promise<T>) {
  await mkdir(directory, { mode: 0o700, recursive: true });
  const temp = await mkdtemp(join(directory, 'job-'));
  try { return await work(temp); }
  finally { await rm(temp, { force: true, recursive: true }); }
}
