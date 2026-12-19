import { defineTool, type Risk, mediaCacheKind, type mediaCacheClearResult, type mediaCacheStatus } from '@sanaa/contracts';
import { z } from 'zod';

type Selection = z.infer<typeof mediaCacheKind> | 'all';
export interface MediaCache {
  status(): Promise<z.infer<typeof mediaCacheStatus>>;
  clear(kind: Selection): Promise<z.infer<typeof mediaCacheClearResult>>;
}

export function bindMediaCache(cache: MediaCache) {
  return { derived: { 'media.cache.status': 'read', 'media.cache.clear': 'write' } satisfies Record<string, Risk>, tools: [
    defineTool({ id: 'media.cache.status', risk: 'read', input: z.strictObject({}), example: {},
      description: 'Read derived media cache sizes by kind and in total, in bytes.', run: () => cache.status() }),
    defineTool({ id: 'media.cache.clear', risk: 'write', ownerOnly: true,
      input: z.strictObject({ kind: z.union([mediaCacheKind, z.literal('all')]).default('all') }), example: { kind: 'all' },
      description: 'Clear one kind of derived media or all kinds. Report files in use by running jobs.',
      run: ({ kind }) => cache.clear(kind) }),
  ] };
}
