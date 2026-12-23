import { json, type CraftEngineStatus, type ModulePublication } from '@sanaa/contracts';
import type { CraftStep } from './ports.js';

export type CraftPlan<Format extends string = string, Source extends string | null = string> = {
  id: string; assetId: Source; operation: string; suffix: string; format: Format; quality?: number;
  steps: readonly CraftStep[]; request: Readonly<Record<string, unknown>>; stripMetadata?: boolean;
};

/** Build a Library output whose provenance records the normalized plan and the program that ran it. */
export function publication(input: {
  plan: CraftPlan<string, string | null>; sourceIds?: readonly string[]; output: string; name: string; engine: Extract<CraftEngineStatus, { ready: true }>['engine'];
  distinct?: boolean;
}): ModulePublication {
  const { plan, output, name, engine } = input;
  const params = json.parse({ request: plan.request, steps: plan.steps, format: plan.format,
    ...plan.quality !== undefined ? { quality: plan.quality } : {}, engine });
  return { id: plan.id, name, path: output, ...input.distinct && { distinct: true }, provenance: { sourceIds: [...input.sourceIds ?? (plan.assetId ? [plan.assetId] : [])], operation: plan.operation, params } };
}

export function outputName(input: { source: string; suffix: string; extension: string; fallback: string }) {
  // Craft project extensions (.tcraft, .mcraft, .deckcraft) are longer than ordinary ones.
  const base = input.source.replace(/\.(?:[a-z0-9]{1,5}|[a-z]+craft)$/i, '').slice(0, 100) || input.fallback;
  return base + '-' + input.suffix + '.' + input.extension;
}

/** The Library name for a new project the caller named; `undefined` keeps the usual name. */
export function projectName(given: unknown, extension: string): string | undefined {
  if (typeof given !== 'string') return;
  const suffix = '.' + extension;
  const base = (given.toLowerCase().endsWith(suffix) ? given.slice(0, -suffix.length) : given).trim().slice(0, 150).trim();
  return base ? base + suffix : undefined;
}
