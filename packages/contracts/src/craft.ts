import { z } from 'zod';
import { id, refusalCode } from './tools.js';

/** 16384 px square is what a Chromium canvas draws; PhotoCraft needed 3 GB for it, inside one job's memory budget. */
export const craftRasterLimits = { side: 16_384, pixels: 16_384 ** 2 } as const;

export const craftEngineInfo = z.strictObject({ id: z.string(), version: z.string() });
export const craftEngineStatus = z.union([
  z.strictObject({ ready: z.literal(true), engine: craftEngineInfo }),
  z.strictObject({ ready: z.literal(false), message: z.string() }),
]);
export type CraftEngineStatus = z.output<typeof craftEngineStatus>;

/** A write that starts a new native document: `id` names the write and its new Library item, and there is no source. */
export const newDocumentTarget = {
  id,
  name: z.string().trim().min(1).max(120).regex(/^[^\\/\p{Cc}]+$/u, 'Use a name without slashes.').optional(),
  stripMetadata: z.boolean().optional(),
};

export const craftJob = z.strictObject({
  id, assetId: id, operation: z.string(), state: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
  progress: z.number().min(0).max(1).nullable(), resultAssetIds: z.array(id).readonly(), notices: z.array(z.string()).readonly(),
  code: refusalCode.optional(), message: z.string().nullable(), errorId: z.string().nullable(), updatedAt: z.number(),
});
export type CraftJob = z.output<typeof craftJob>;
export const craftFinalStates: readonly CraftJob['state'][] = ['succeeded', 'failed', 'cancelled'];

/**
 * Every engine executable override as [engine ID, environment variable]. The server reads these variables and the
 * desktop app forwards them to the server it starts, so both sides share this one list.
 */
export const craftEnginePaths = [
  ['photocraft', 'SANAA_PHOTOCRAFT_PATH'],
  ['lightcraft', 'SANAA_LIGHTCRAFT_PATH'],
  ['pdfcraft', 'SANAA_PDFCRAFT_PATH'],
  ['soundcraft', 'SANAA_SOUNDCRAFT_PATH'],
  ['texturecraft', 'SANAA_TEXTURECRAFT_PATH'],
  ['vectorcraft', 'SANAA_VECTORCRAFT_PATH'],
  ['materialcraft', 'SANAA_MATERIALCRAFT_PATH'],
  ['filmcraft', 'SANAA_FILMCRAFT_PATH'],
  ['anicraft', 'SANAA_ANICRAFT_PATH'],
  ['figcraft', 'SANAA_FIGCRAFT_PATH'],
  ['designcraft', 'SANAA_DESIGNCRAFT_PATH'],
  ['effectcraft', 'SANAA_EFFECTCRAFT_PATH'],
  ['deckcraft', 'SANAA_DECKCRAFT_PATH'],
] as const;
export type CraftEnginePathVariable = (typeof craftEnginePaths)[number][1];
