import { json, type CraftEngineStatus, type ModulePublication } from '@sanaa/contracts';
import type { CraftStep } from './ports.js';

export type CraftPlan<Format extends string = string, Source extends string | null = string> = {
  id: string; assetId: Source; operation: string; suffix: string; format: Format; quality?: number;
  steps: readonly CraftStep[]; request: Readonly<Record<string, unknown>>; stripMetadata?: boolean;
};

/** Build a Library output whose provenance records the normalized plan and the program that ran it. */
export function publication(input: {
  plan: CraftPlan<string, string | null>; sourceIds?: readonly string[]; output: string; name: string; engine: Extract<CraftEngineStatus, { ready: true }>['engine'];
}): ModulePublication {
  const { plan, output, name, engine } = input;
  const params = json.parse({ request: plan.request, steps: plan.steps, format: plan.format,
    ...plan.quality !== undefined ? { quality: plan.quality } : {}, engine });
  return { id: plan.id, name, path: output, provenance: { sourceIds: [...input.sourceIds ?? (plan.assetId ? [plan.assetId] : [])], operation: plan.operation, params } };
}

export function outputName(input: { source: string; suffix: string; extension: string; fallback: string }) {
  const base = input.source.replace(/\.[a-z0-9]{1,5}$/i, '').slice(0, 100) || input.fallback;
  return base + '-' + input.suffix + '.' + input.extension;
}
