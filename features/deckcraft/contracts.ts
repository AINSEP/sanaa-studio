import { id, type Risk } from '@sanaa/contracts';
import { maxStepBytes, parameterIssues, stepIssues } from '@sanaa/craft/hygiene';
import { z } from 'zod';

// Literal slide and notes copy can contain links and paths. Layout names and other strings get path checks.
export const deckHygiene = { label: 'DeckCraft', strictStrings: true, caseSensitiveText: true, nonPathKeys: new Set(['title', 'body']) };

/** The output asset ID and the Library presentation the host stages for the engine. */
const target = { id, assetId: id, stripMetadata: z.boolean().optional() };
const slideIndex = z.number().int().nonnegative();

export const inspectInput = z.strictObject({ assetId: id });
export const pdfOptions = z.strictObject({
  layout: z.enum(['slides', 'notes', 'handouts']).optional(),
  perPage: z.literal([1, 2, 3, 4, 6, 9]).optional(),
  paper: z.enum(['letter', 'a4', 'legal', 'a3']).optional(),
  orientation: z.enum(['portrait', 'landscape']).optional(),
  dpi: z.number().min(36).max(600).optional(),
  // DeckCraft accepts zero-based arrays or one-based range strings such as "1-3,5".
  slides: z.union([
    z.array(slideIndex).min(1).max(1000),
    z.string().max(1000).regex(/^[1-9]\d*(?: *- *[1-9]\d*)?(?: *, *[1-9]\d*(?: *- *[1-9]\d*)?)*$/),
  ]).optional(),
  includeHidden: z.boolean().optional(),
  textLayer: z.boolean().optional(),
  frame: z.boolean().optional(),
});

export const exportInput = pdfOptions.extend({ ...target, format: z.literal('pdf').default('pdf') });

/** `[x, y, width, height]` in slide points. */
const pictureRect = z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]);
export type PictureRect = z.output<typeof pictureRect>;
const picture = z.strictObject({ assetId: id, rect: pictureRect.optional() });

export const addPictureInput = z.strictObject({ ...target, slide: slideIndex, picture });

export const addSlideInput = z.strictObject({
  ...target, at: slideIndex.optional(), picture: picture.optional(),
  layout: z.string().min(1).max(maxStepBytes).optional(),
  title: z.string().max(maxStepBytes).optional(),
  body: z.string().max(maxStepBytes).optional(),
}).superRefine(({ id: _id, assetId: _assetId, stripMetadata: _stripMetadata, picture: _picture, ...params }, context) => {
  for (const issue of parameterIssues(params, deckHygiene)) context.addIssue({ code: 'custom', ...issue });
});

const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** The engine validates command IDs and command-specific parameters after Sanaa checks the input. */
export const anyCommandInput = z.strictObject({
  ...target, steps: z.array(anyCommandStep).min(1).max(8),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, deckHygiene)) context.addIssue({ code: 'custom', ...issue, path: ['steps', ...issue.path] });
});
export type AnyCommandInput = z.output<typeof anyCommandInput>;

export const deckTools = {
  'deck.inspect': { risk: 'read', command: 'document.inspect', input: inspectInput },
  'deck.export': { risk: 'write', command: 'file.export', input: exportInput },
  'deck.add_slide': { risk: 'write', command: 'slide.new', input: addSlideInput },
  'deck.add_picture': { risk: 'write', command: 'insert.picture', input: addPictureInput },
  'deck.run_command': { risk: 'write', input: anyCommandInput },
} as const satisfies Record<string, { risk: Risk; command?: string; input: z.ZodType }>;

export type DeckFormat = 'pdf' | 'source';
export type DeckEdit = z.output<typeof pdfOptions> & { picture?: { slide?: number; rect?: PictureRect } };
export type DeckInspection = { assetId: string; inspection: string };
