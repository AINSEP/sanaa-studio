import { studioLimits } from '@sanaa/contracts';
import { z } from 'zod';
import { craftEngineInfo, craftEngineStatus, craftFinalStates, craftJob, craftRasterLimits, id } from '@sanaa/contracts';

/**
 * PhotoCraft's tool inputs, job state and the closed command allow-list. Pure data: no React, server wiring or engine
 * adapter, so Studio, the server and the M4 adapter can all import it. Every schema converts to JSON Schema, so it has
 * no transforms or custom refinements; checks that need the source image's size run in the tools.
 */

/** The largest side and pixel count an edit may produce; the second matches the Library's image decode limit. */
export const maxSide = craftRasterLimits.side;
export const maxPixels = craftRasterLimits.pixels;
/** Source coordinates are bounded again against the real image size before a job is queued. */
const coordinate = z.number().int().min(0).max(maxPixels);
const span = z.number().int().min(1).max(maxPixels);
const side = z.number().int().min(1).max(maxSide);
const level = (min: number, max: number) => z.number().int().min(min).max(max).default(0);

export const exportFormat = z.enum(['png', 'jpeg', 'webp']);
export type ExportFormat = z.output<typeof exportFormat>;

/** `id` names the job and the new Library asset it creates; send a fresh UUID per edit. `assetId` is the source image. */
const target = { id, assetId: id, stripMetadata: z.boolean().optional() };
export const adjustInput = z.strictObject({ ...target, brightness: level(-100, 100), contrast: level(-50, 100), saturation: level(-100, 100) });
export const cropInput = z.strictObject({ ...target, x: coordinate, y: coordinate, width: span, height: span });
export const resizeInput = z.strictObject({ ...target, width: side, height: side });
export const exportInput = z.strictObject({ ...target, format: exportFormat, quality: z.number().int().min(1).max(100).optional() });
export const inspectInput = z.strictObject({ assetId: id });
export const jobRequest = z.strictObject({ id });

/**
 * The typed engine commands `photo.run_command` accepts as `{command, params}`, each with a safe subset of its
 * parameters. Other catalog commands go through `steps` (see `anyCommandInput`).
 */
export const commandParams = {
  'image.adjustments.brightnessContrast': z.strictObject({ brightness: level(-150, 150), contrast: level(-50, 100) }),
  'image.adjustments.hueSaturation': z.strictObject({ hue: level(-180, 180), saturation: level(-100, 100), lightness: level(-100, 100) }),
  'image.adjustments.exposure': z.strictObject({
    exposure: z.number().min(-20).max(20).default(0), offset: z.number().min(-0.5).max(0.5).default(0), gamma: z.number().min(0.01).max(9.99).default(1),
  }),
  'image.adjustments.vibrance': z.strictObject({ vibrance: level(-100, 100), saturation: level(-100, 100) }),
  'image.adjustments.invert': z.strictObject({}),
  'image.adjustments.desaturate': z.strictObject({}),
  'image.imageRotation.flipCanvasHorizontal': z.strictObject({}),
  'image.imageRotation.flipCanvasVertical': z.strictObject({}),
  'image.crop': z.strictObject({ x: coordinate, y: coordinate, width: span, height: span }),
  'image.imageSize': z.strictObject({ width: side, height: side }),
} as const;
export type CommandId = keyof typeof commandParams;
export const commandIds = Object.keys(commandParams) as CommandId[];
/** A typed engine step: a listed command, or the flatten Sanaa puts before a colour edit of a layered source. */
export type TypedStepId = CommandId | 'layer.flattenImage';

/** English labels for `photo.list_commands`; agents read them, Studio does not show them. */
export const commandLabels: Readonly<Record<CommandId, string>> = {
  'image.adjustments.brightnessContrast': 'Brightness and contrast',
  'image.adjustments.hueSaturation': 'Hue, saturation and lightness',
  'image.adjustments.exposure': 'Exposure, offset and gamma',
  'image.adjustments.vibrance': 'Vibrance and saturation',
  'image.adjustments.invert': 'Invert colors',
  'image.adjustments.desaturate': 'Desaturate',
  'image.imageRotation.flipCanvasHorizontal': 'Flip horizontally',
  'image.imageRotation.flipCanvasVertical': 'Flip vertically',
  'image.crop': 'Crop to a rectangle in source pixels',
  'image.imageSize': 'Resize to exact pixel dimensions',
};

const command = <K extends CommandId>(key: K) => z.strictObject({ ...target, command: z.literal(key), params: commandParams[key] });
export const typedCommandInput = z.discriminatedUnion('command', [
  command('image.adjustments.brightnessContrast'), command('image.adjustments.hueSaturation'), command('image.adjustments.exposure'),
  command('image.adjustments.vibrance'), command('image.adjustments.invert'), command('image.adjustments.desaturate'),
  command('image.imageRotation.flipCanvasHorizontal'), command('image.imageRotation.flipCanvasVertical'),
  command('image.crop'), command('image.imageSize'),
]);
export type TypedCommandInput = z.output<typeof typedCommandInput>;

/** The most steps one `photo.run_command` request may hold, and the largest JSON text of one step's parameters. */
export const maxSteps = 8;
export const maxStepBytes = studioLimits.craftStepParameterBytes;
export const maxStepsBytes = studioLimits.craftParameterBytes;
const commandReference = { command: z.string().min(1).max(128) };
/** Any PhotoCraft command with its own parameters; Sanaa checks their shape and hygiene, PhotoCraft checks their meaning. */
export const anyCommandStep = z.strictObject({ ...commandReference, params: z.record(z.string(), z.unknown()) });
export type AnyCommandStep = z.output<typeof anyCommandStep>;
/** Any PhotoCraft commands, run in order on one private copy of the source; `format` defaults to the source's. */
export const anyCommandInput = z.strictObject({ ...target, steps: z.array(anyCommandStep).min(1).max(maxSteps), format: exportFormat.optional() });
export type AnyCommandInput = z.output<typeof anyCommandInput>;
export const runCommandInput = z.union([typedCommandInput, anyCommandInput]);
export type RunCommandInput = z.output<typeof runCommandInput>;

export const listCommandsInput = z.strictObject({
  /** Words that must all appear in a command's ID or label, ignoring case. */
  query: z.string().max(100).optional(),
  /** The `next` value of the previous page. */
  cursor: z.string().max(128).optional(),
  limit: z.number().int().min(1).max(50).default(50),
});
export const describeCommandInput = z.strictObject(commandReference);

export const engineInfo = craftEngineInfo;
export const engineStatus = craftEngineStatus;
export type EngineStatus = z.output<typeof engineStatus>;

export const photoJob = craftJob.extend({
  /** Each step's output after success. This engine data may contain text from the image. */
  engineOutput: z.array(z.strictObject({ command: z.string(), text: z.string() })).nullable(),
});
export type PhotoJob = z.output<typeof photoJob>;
export const finalStates = craftFinalStates;

/**
 * One page of `photo.list_commands`: whether the engine is ready, which committed catalog is listed (`null` when only
 * the typed commands are), matching commands, ranked matches, and the cursor for the next page.
 */
export const commandList = z.strictObject({
  status: engineStatus,
  catalog: z.string().nullable(),
  /** On a searched first page whose `commands` is empty; `best` is absent when no command is close. */
  note: z.string().optional(),
  /** Ranked matches with their parameter docs, only on a first page with a query; a match need not hold every word. */
  best: z.array(z.strictObject({ id: z.string(), label: z.string(), params: z.string() })).optional(),
  commands: z.array(z.strictObject({ id: z.string(), label: z.string() })),
  next: z.string().nullable(),
});

/** Open one Library image in the live editor. */
export const documentOpenInput = z.strictObject({ assetId: id });
/** PhotoCraft commands to run, in order, on the document that is open in the editor. */
export const documentEditInput = z.strictObject({ steps: z.array(anyCommandStep).min(1).max(maxSteps) });
/** Save the open document to the Library as a new layered PSD. */
export const documentSaveInput = z.strictObject({ id, name: z.string().trim().min(1).max(120).optional() });
export const documentInput = z.strictObject({});

/** One layer as PhotoCraft lists it. `id` is what `layer.select` takes. */
export type DocumentLayer = { id: number; name: string; kind: string; visible: boolean; opacity: number; selected: boolean };
/** A layered PSD after an edit, with a PNG picture of its canvas. */
export type EditedDocument = { bytes: Uint8Array; preview: Uint8Array; width: number; height: number; layers: DocumentLayer[] };
