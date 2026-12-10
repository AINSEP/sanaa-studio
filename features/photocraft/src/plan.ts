import { Refusal, type ModuleImage } from '@sanaa/contracts';
import type { z } from 'zod';
import {
  maxPixels, type adjustInput, type AnyCommandInput, type cropInput, type ExportFormat, type exportInput, type resizeInput, type TypedCommandInput,
} from '../contracts.js';
import type { AnyEngineStep, EngineStep } from './ports.js';

type Common = { id: string; assetId: string; operation: string; suffix: string; format: ExportFormat; quality?: number; request: Readonly<Record<string, unknown>> };
/**
 * A validated edit ready to queue: the engine steps, the output format and the normalized request for provenance.
 * `typed` plans run the closed command list; `catalog` plans run checked catalog commands on exactly `version`.
 */
export type Plan = Common & ({ mode: 'typed'; steps: readonly EngineStep[] } | { mode: 'catalog'; steps: readonly AnyEngineStep[]; version: string });
type Target = { id: string; assetId: string };

const formats: Readonly<Record<string, ExportFormat>> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp' };
/** Edits keep the source format when the Library can store it, and fall back to PNG. */
export const sameFormat = (image: ModuleImage) => formats[image.mime] ?? 'png';

function plan(target: Target, required: Omit<Common, 'id' | 'assetId' | 'request'> & { steps: readonly EngineStep[]; request: object }): Plan {
  return { id: target.id, assetId: target.assetId, mode: 'typed', ...required, request: { ...required.request } };
}

export function adjustPlan(input: z.output<typeof adjustInput>, image: ModuleImage): Plan {
  const { id, assetId, ...request } = input;
  const steps: EngineStep[] = [];
  if (request.brightness || request.contrast) {
    steps.push({ command: 'image.adjustments.brightnessContrast', params: { brightness: request.brightness, contrast: request.contrast } });
  }
  if (request.saturation) steps.push({ command: 'image.adjustments.hueSaturation', params: { hue: 0, saturation: request.saturation, lightness: 0 } });
  if (!steps.length) throw new Refusal('invalid_input', 'Move a slider before applying an adjustment.');
  return plan({ id, assetId }, { operation: 'photo.adjust', suffix: 'adjusted', steps, format: sameFormat(image), request });
}

export function cropPlan(input: z.output<typeof cropInput>, image: ModuleImage): Plan {
  const { id, assetId, ...rect } = input;
  checkCrop(rect, image);
  return plan({ id, assetId }, { operation: 'photo.crop', suffix: 'cropped', steps: [{ command: 'image.crop', params: rect }], format: sameFormat(image), request: rect });
}

export function resizePlan(input: z.output<typeof resizeInput>, image: ModuleImage): Plan {
  const { id, assetId, ...size } = input;
  checkSize(size);
  return plan({ id, assetId }, { operation: 'photo.resize', suffix: 'resized', steps: [{ command: 'image.imageSize', params: size }], format: sameFormat(image), request: size });
}

export function exportPlan(input: z.output<typeof exportInput>): Plan {
  const { id, assetId, ...request } = input;
  return plan({ id, assetId }, { operation: 'photo.export', suffix: 'export', steps: [], format: request.format, quality: request.quality, request });
}

export function commandPlan(input: TypedCommandInput, image: ModuleImage): Plan {
  const { id, assetId, command, params } = input;
  if (command === 'image.crop') checkCrop(params, image);
  if (command === 'image.imageSize') checkSize(params);
  return plan({ id, assetId }, {
    operation: 'photo.run_command', suffix: 'edited', steps: [{ command, params }], format: sameFormat(image), request: { command, params },
  });
}

/** Catalog steps were checked by `checkSteps`; the output keeps the source format unless the request names one. */
export function catalogPlan(input: AnyCommandInput, image: ModuleImage, version: string): Plan {
  const { id, assetId, steps, format = sameFormat(image) } = input;
  return {
    id, assetId, mode: 'catalog', operation: 'photo.run_command', suffix: 'edited', steps, format, version,
    request: { steps: steps.map(step => ({ command: step.command, params: step.params })), format },
  };
}

/** A crop rectangle must lie inside the source image, in its pixel coordinates. */
function checkCrop(rect: { x: number; y: number; width: number; height: number }, image: ModuleImage) {
  if (rect.x + rect.width > image.width || rect.y + rect.height > image.height) {
    throw new Refusal('invalid_input', 'The crop must fit inside the ' + image.width + ' × ' + image.height + ' pixel image.');
  }
}

function checkSize(size: { width: number; height: number }) {
  if (size.width * size.height > maxPixels) throw new Refusal('invalid_input', 'The new size is too large. Keep it under 32 million pixels.');
}

/** The new asset's name: the source name without its extension, the edit, and the output extension. */
export function outputName(source: string, plan: Plan) {
  const base = source.replace(/\.[a-z0-9]{1,5}$/i, '').slice(0, 100) || 'image';
  return base + '-' + plan.suffix + '.' + (plan.format === 'jpeg' ? 'jpg' : plan.format);
}
