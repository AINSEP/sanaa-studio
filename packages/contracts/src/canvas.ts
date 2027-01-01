import { studioLimits } from './studio-limits.js';
import { z } from 'zod';
import { id, label } from './tools.js';

const fraction = z.number().min(0).max(1);
export const bounds = z.strictObject({ x: fraction, y: fraction, width: fraction.gt(0), height: fraction.gt(0) })
  .refine(b => b.x + b.width <= 1 + Number.EPSILON && b.y + b.height <= 1 + Number.EPSILON, 'Bounds must fit in the artboard.');
export const anchor = z.enum(['top-left', 'top-right', 'centre', 'bottom-left', 'bottom-right']);
export const color = z.string().regex(/^#[a-fA-F0-9]{6}$/);
export const canvasMode = z.enum(['design', 'photo', 'sketch']);
export const engineId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export const rotation = z.number().min(-360).max(360);
const pathCoordinate = z.number().min(-1_000_000).max(1_000_000);
export const pathViewBox = z.strictObject({ x: pathCoordinate, y: pathCoordinate,
  width: pathCoordinate.positive(), height: pathCoordinate.positive() });
/** The widest side Chromium draws on a canvas at that area, and what sharp renders here in about a second. */
export const artboardSide = 16_384;
export const pathDataLimit = 1_000_000;
/** The largest SVG a canvas imports, in bytes, and what Studio says about it. */
export const svgImportLimit = 1_000_000;
export const svgImportMessage = 'Pick an SVG file under 1 MB.';
export const canvasTextLimit = 100_000;
export const inkPoints = z.array(z.tuple([fraction, fraction])).min(2).max(20_480);
export const vectorPath = z.strictObject({
  kind: z.literal('path'), d: z.string().min(1).max(pathDataLimit).regex(/^[Mm][AaCcHhLlMmQqSsTtVvZzEe0-9.,+\s-]*$/),
  viewBox: pathViewBox, fill: color.nullable(), stroke: color.optional(),
  strokeWidth: z.number().positive().max(10_000).optional(), ink: inkPoints.optional(),
});
export const pose = z.strictObject({ id, bounds, rotation });
export const canvasViewport = z.strictObject({ x: z.number().min(-320).max(320), y: z.number().min(-320).max(320),
  zoom: z.number().min(0.01).max(80) });
export const sketchTool = z.enum(['select', 'draw', 'pan', 'erase']);
export const canvasViewId = z.string().min(1).max(64).describe('Leave out view to use the view the person used last.');
export const canvasInteraction = z.strictObject({ selection: z.array(id).max(studioLimits.canvasLayers), viewport: canvasViewport, sketchTool });
export const canvasInk = pose.extend({ points: inkPoints });
export const layerContent = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('image'), assetId: id }),
  z.strictObject({ kind: z.literal('text'), text: z.string().max(canvasTextLimit), color, fontId: id.optional(), fontSize: z.number().positive().optional() }),
  z.strictObject({ kind: z.literal('shape'), shape: z.enum(['rectangle', 'ellipse']), color }),
  z.strictObject({ kind: z.literal('group') }),
  vectorPath,
]);
const resizePin = z.enum(['left', 'right', 'top', 'bottom', 'centerX', 'centerY']);
export const layerResize = z.strictObject({
  pin: z.array(resizePin).max(resizePin.options.length),
  scale: z.enum(['fit', 'fill', 'none', 'stretch']),
});
// Stored resize copies can extend past the artboard. Add and pose inputs still use bounded coordinates.
const layerBounds = z.strictObject({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() });
export const layer = z.strictObject({
  id, name: label, parentId: id.nullable(), bounds: layerBounds, rotation, content: layerContent, opacity: fraction.optional(),
  locked: z.boolean().optional(), hidden: z.boolean().optional(), resize: layerResize.optional(),
});
export type LayerResize = z.infer<typeof layerResize>;
export const artboard = z.strictObject({ id, name: label, width: z.number().int().min(16).max(artboardSide), height: z.number().int().min(16).max(artboardSide), layers: z.array(layer).max(studioLimits.canvasLayers) });
export const canvasPage = z.strictObject({ id, name: label, artboards: z.array(artboard).max(studioLimits.canvasArtboards) });
export const document = z.strictObject({ id, slug: z.string(), name: label, revision: z.number().int(), mode: canvasMode.optional(), engine: engineId.optional(), pages: z.array(canvasPage).max(studioLimits.canvasPages) });
export type Bounds = z.infer<typeof bounds>;
export type Layer = z.infer<typeof layer>;
export type Artboard = z.infer<typeof artboard>;
export type CanvasDocument = z.infer<typeof document>;
export type CanvasMode = z.infer<typeof canvasMode>;
export type CanvasViewport = z.infer<typeof canvasViewport>;
export type CanvasInteraction = z.infer<typeof canvasInteraction>;
export type CanvasPose = z.infer<typeof pose>;
export type CanvasInk = z.infer<typeof canvasInk>;
export type VectorPath = z.infer<typeof vectorPath>;

export const canvasResizePreset = z.enum(['instagram-square', 'instagram-portrait', 'story', 'youtube', 'custom']);
export type CanvasResizePreset = z.infer<typeof canvasResizePreset>;
export const canvasResizeSizes: Record<Exclude<CanvasResizePreset, 'custom'>, { width: number; height: number }> = {
  'instagram-square': { width: 1080, height: 1080 },
  'instagram-portrait': { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
  youtube: { width: 1920, height: 1080 },
};

export const canvasMediaLinks = z.array(z.object({ layerId: id, assetId: id, state: z.enum(['available', 'missing']) }));

export const canvasShortcutTools = {
  delete: 'canvas.layers.delete', left: 'canvas.layers.nudge', right: 'canvas.layers.nudge',
  up: 'canvas.layers.nudge', down: 'canvas.layers.nudge', clear: 'canvas.interaction.set',
  selectAll: 'canvas.interaction.select_all', copy: 'canvas.layers.copy', paste: 'canvas.layers.paste',
  duplicate: 'canvas.layers.duplicate', undo: 'canvas.history.undo', redo: 'canvas.history.redo',
} as const;

const chords = [
  { key: 'Backspace', action: 'delete' }, { key: 'Delete', action: 'delete' },
  { key: 'ArrowLeft', action: 'left' }, { key: 'ArrowRight', action: 'right' },
  { key: 'ArrowUp', action: 'up' }, { key: 'ArrowDown', action: 'down' },
  { key: 'Escape', action: 'clear' }, { key: 'a', mod: true, action: 'selectAll' },
  { key: 'c', mod: true, action: 'copy' }, { key: 'v', mod: true, action: 'paste' },
  { key: 'd', mod: true, action: 'duplicate' }, { key: 'z', mod: true, action: 'undo' },
  { key: 'z', mod: true, shift: true, action: 'redo' }, { key: 'y', mod: true, action: 'redo' },
] as const;
export const canvasShortcuts = chords.map(chord => ({
  action: chord.action, key: chord.key, mod: 'mod' in chord, shift: 'shift' in chord,
}));

/** What `canvas.shortcuts.list` answers. */
export const canvasShortcutList: z.ZodType<typeof canvasShortcuts> = z.array(z.object({
  action: z.enum(['delete', 'left', 'right', 'up', 'down', 'clear', 'selectAll', 'copy', 'paste', 'duplicate', 'undo', 'redo']),
  key: z.enum(['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'a', 'c', 'v', 'd', 'z', 'y']),
  mod: z.boolean(), shift: z.boolean(),
}));

const historyStep = z.object({ command: z.string(), revision: z.number() });
export const canvasHistory = z.object({ undo: z.array(historyStep), redo: z.array(historyStep), limit: z.number() });
export type CanvasHistory = z.output<typeof canvasHistory>;
export const canvasClipboard = z.object({ count: z.number() });
export type CanvasClipboard = z.output<typeof canvasClipboard>;
export const canvasEngineList = z.object({ defaults: z.record(canvasMode, z.string()), options: z.array(z.object({
  id: z.string(), label: z.string(), modes: z.array(canvasMode), ink: z.boolean().optional(),
})) });
export type CanvasEngineList = z.output<typeof canvasEngineList>;
