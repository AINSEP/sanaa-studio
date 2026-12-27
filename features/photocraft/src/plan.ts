import { psdMime, Refusal, type ModuleImage } from '@sanaa/contracts';
import { outputName as craftOutputName, type CraftPlan } from '@sanaa/craft/plan';
import type { z } from 'zod';
import {
  maxPixels, type adjustInput, type AnyCommandInput, type cropInput, type ExportFormat, type exportInput, type resizeInput, type TypedCommandInput,
} from '../contracts.js';
import type { AnyEngineStep, EngineStep } from './ports.js';

type Common = Omit<CraftPlan<ExportFormat>, 'steps'>;
/**
 * A validated edit ready to queue: the engine steps, the output format and the normalized request for provenance.
 * `typed` plans run the closed command list; `catalog` plans run any engine commands that passed `checkSteps`.
 */
export type Plan = Common & ({ mode: 'typed'; steps: readonly EngineStep[] } | { mode: 'catalog'; steps: readonly AnyEngineStep[] });
type Target = Pick<Common, 'id' | 'assetId' | 'stripMetadata'>;

const formats: Readonly<Record<string, ExportFormat>> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp' };
/** Edits keep the source format when the Library can store it, and fall back to PNG. */
const sameFormat = (image: ModuleImage) => formats[image.mime] ?? 'png';

function plan(target: Target, required: Omit<Common, keyof Target | 'request'> & { steps: readonly EngineStep[]; request: object }): Plan {
  return { ...target, mode: 'typed', ...required, request: { ...required.request } };
}

/**
 * Colour commands change one layer, the active one, which in a saved PSD may be text or empty. Flattening first makes
 * them change the whole picture, as they do on any other image; the source PSD keeps its layers.
 */
const wholePicture = (image: ModuleImage, steps: readonly EngineStep[]): readonly EngineStep[] =>
  image.mime === psdMime ? [{ command: 'layer.flattenImage', params: {} }, ...steps] : steps;

export function adjustPlan(input: z.output<typeof adjustInput>, image: ModuleImage): Plan {
  const { id, assetId, stripMetadata, ...request } = input;
  const steps: EngineStep[] = [];
  if (request.brightness || request.contrast) {
    steps.push({ command: 'image.adjustments.brightnessContrast', params: { brightness: request.brightness, contrast: request.contrast } });
  }
  if (request.saturation) steps.push({ command: 'image.adjustments.hueSaturation', params: { hue: 0, saturation: request.saturation, lightness: 0 } });
  if (!steps.length) throw new Refusal('invalid_input', 'Move a slider before applying an adjustment.');
  return plan({ id, assetId, stripMetadata }, { operation: 'photo.adjust', suffix: 'adjusted', steps: wholePicture(image, steps), format: sameFormat(image), request });
}

export function cropPlan(input: z.output<typeof cropInput>, image: ModuleImage): Plan {
  const { id, assetId, stripMetadata, ...rect } = input;
  checkCrop(rect, image);
  return plan({ id, assetId, stripMetadata }, { operation: 'photo.crop', suffix: 'cropped', steps: [{ command: 'image.crop', params: rect }], format: sameFormat(image), request: rect });
}

export function resizePlan(input: z.output<typeof resizeInput>, image: ModuleImage): Plan {
  const { id, assetId, stripMetadata, ...size } = input;
  checkSize(size);
  return plan({ id, assetId, stripMetadata }, { operation: 'photo.resize', suffix: 'resized', steps: [{ command: 'image.imageSize', params: size }], format: sameFormat(image), request: size });
}

export function exportPlan(input: z.output<typeof exportInput>): Plan {
  const { id, assetId, stripMetadata, ...request } = input;
  return plan({ id, assetId, stripMetadata }, { operation: 'photo.export', suffix: 'export', steps: [], format: request.format, quality: request.quality, request });
}

export function commandPlan(input: TypedCommandInput, image: ModuleImage): Plan {
  const { id, assetId, stripMetadata, command, params } = input;
  if (command === 'image.crop') checkCrop(params, image);
  if (command === 'image.imageSize') checkSize(params);
  return plan({ id, assetId, stripMetadata }, {
    operation: 'photo.run_command', suffix: editName([{ command }]),
    steps: command.startsWith('image.adjustments.') ? wholePicture(image, [{ command, params }]) : [{ command, params }], format: sameFormat(image), request: { command, params },
  });
}

/** Steps were checked by `checkSteps`; the output keeps the source format unless the request names one. */
export function catalogPlan(input: AnyCommandInput, image: ModuleImage): Plan {
  const { id, assetId, stripMetadata, steps, format = sameFormat(image) } = input;
  return {
    id, assetId, stripMetadata, mode: 'catalog', operation: 'photo.run_command', suffix: editName(steps), steps, format,
    request: { steps: steps.map(step => ({ command: step.command, params: step.params })), format },
  };
}

/** Names a single command's output after it ("image.adjustments.invert" gives "invert"); a chain stays "edited". */
function editName(steps: readonly { command: string }[]) {
  const only = steps.length === 1 ? steps[0]!.command.split('.').at(-1)! : '';
  return only.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'edited';
}

/** A crop rectangle must lie inside the source image, in its pixel coordinates. */
function checkCrop(rect: { x: number; y: number; width: number; height: number }, image: ModuleImage) {
  if (rect.x + rect.width > image.width || rect.y + rect.height > image.height) {
    throw new Refusal('invalid_input', 'The crop must fit inside the ' + image.width + ' × ' + image.height + ' pixel image.');
  }
}

function checkSize(size: { width: number; height: number }) {
  if (size.width * size.height > maxPixels) throw new Refusal('invalid_input', 'The new size is too large. Keep it under 268 million pixels.');
}

/** The new asset's name: the source name without its extension, the edit, and the output extension. */
export function outputName(source: string, plan: Plan) {
  return craftOutputName({ source, suffix: plan.suffix, extension: plan.format === 'jpeg' ? 'jpg' : plan.format, fallback: 'image' });
}
