import { z } from 'zod';

export const mediaCacheKind = z.enum(['proxies', 'thumbnails', 'waveforms', 'transcodes', 'previews']);
export type MediaCacheKind = z.infer<typeof mediaCacheKind>;
const bytes = z.int().nonnegative();
export const mediaCacheStatus = z.strictObject({
  bytesByKind: z.record(mediaCacheKind, bytes),
  totalBytes: bytes,
});
export const mediaCacheClearResult = z.strictObject({
  status: mediaCacheStatus,
  clearedBytes: bytes,
  skipped: z.array(z.strictObject({ kind: mediaCacheKind, file: z.string(), bytes })),
});
