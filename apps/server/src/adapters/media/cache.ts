import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, rm, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { mediaCacheKind, type MediaCacheKind } from '@sanaa/contracts';
import type { MediaCache } from '@sanaa/media-library';

type CachedFile = { file: string; path: string; job: string; bytes: number; kind: MediaCacheKind };

export type MediaWorkspace = <T>(kind: MediaCacheKind, work: (directory: string) => Promise<T>) => Promise<T>;

export function createMediaCache(root: string): MediaCache & { workspace: MediaWorkspace } {
  const active = new Set<string>();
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
    status,
    async clear(kind) {
      const skipped = [];
      let clearedBytes = 0;
      for (const entry of (await scan(kind === 'all' ? mediaCacheKind.options : [kind])).flat()) {
        const { file, path, job, bytes } = entry;
        if (active.has(job)) skipped.push({ file, bytes, kind: entry.kind });
        else if (await unlink(path).then(() => true, missing)) clearedBytes += bytes;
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
