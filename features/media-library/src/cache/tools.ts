import { defineTool, type Risk, mediaCacheKind, type mediaCacheClearResult, type mediaCacheStatus } from '@sanaa/contracts';
import { z } from 'zod';
import { clearCache } from './approval-subjects.js';

type Selection = z.infer<typeof mediaCacheKind> | 'all';
export interface MediaCache {
  status(): Promise<z.infer<typeof mediaCacheStatus>>;
  clear(kind: Selection): Promise<z.infer<typeof mediaCacheClearResult>>;
}

export function bindMediaCache(cache: MediaCache) {
  return { derived: { 'media.cache.status': 'read', 'media.cache.clear': 'irreversible' } satisfies Record<string, Risk>, tools: [
    defineTool({ id: 'media.cache.status', risk: 'read', input: z.strictObject({}), example: {}, keywords: ['cache size', 'disk space', 'storage usage', 'media cache', 'proxies size'],
      description: 'Read derived media cache disk usage in bytes, broken down by cache kind and total.\nUse when: Checking how much disk space proxies, thumbnails, waveforms, transcodes, and previews are using.\nDon\'t use when: Deleting cached files (use media.cache.clear instead) or checking RAM/CPU usage of processes (use diagnostics.memory.get instead).\nArguments: None (pass {}).\nReturns: Object with bytesByKind (counts for proxies, thumbnails, waveforms, transcodes, previews) and totalBytes.\nSide effects: None; read-only disk size scan.\nFails when: invalid_input if unexpected fields are passed.\nExample requests: "how much disk space is the media cache using?"; "check the size of my video proxies and thumbnails".', run: () => cache.status() }),
    defineTool({ id: 'media.cache.clear', approvalSubject: clearCache, risk: 'irreversible', keywords: ['clear cache', 'free disk space', 'delete proxies', 'purge thumbnails'],
      input: z.strictObject({ kind: z.union([mediaCacheKind, z.literal('all')]).default('all') }), example: { kind: 'all' },
      description: 'Clear one derived media cache kind or all cache kinds while preserving files locked by running jobs.\nUse when: Freeing local disk space used by regenerable proxies, thumbnails, waveforms, transcodes, or previews.\nDon\'t use when: Checking cache sizes without deleting anything (use media.cache.status instead) or trashing original Library assets (use asset.trash instead).\nArguments: kind (optional: "proxies", "thumbnails", "waveforms", "transcodes", "previews", or "all"; default "all").\nReturns: Object with updated status ({ bytesByKind, totalBytes }), clearedBytes, and skipped (array of { kind, file, bytes } currently in use).\nSide effects: Deletes derived cache files on disk; never modifies or deletes original Library assets.\nFails when: invalid_input if kind is not a recognized cache kind or "all".; approval_required if an agent calls without owner approval\nExample requests: "clear all media caches to free up disk space"; "delete cached video proxies".',
      run: ({ kind }) => cache.clear(kind) }),
  ] };
}
