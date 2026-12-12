import { z } from 'zod';
import { id, refusalCode } from './tools.js';

export const craftRasterLimits = { side: 8192, pixels: 32_000_000 } as const;

export const craftEngineInfo = z.strictObject({ id: z.string(), version: z.string() });
export const craftEngineStatus = z.union([
  z.strictObject({ ready: z.literal(true), engine: craftEngineInfo }),
  z.strictObject({ ready: z.literal(false), message: z.string() }),
]);
export type CraftEngineStatus = z.output<typeof craftEngineStatus>;

export const craftJob = z.strictObject({
  id, assetId: id, operation: z.string(), state: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
  progress: z.number().min(0).max(1).nullable(), resultAssetIds: z.array(id).readonly(), notices: z.array(z.string()).readonly(),
  code: refusalCode.optional(), message: z.string().nullable(), errorId: z.string().nullable(), updatedAt: z.number(),
});
export type CraftJob = z.output<typeof craftJob>;
export const craftFinalStates: readonly CraftJob['state'][] = ['succeeded', 'failed', 'cancelled'];
