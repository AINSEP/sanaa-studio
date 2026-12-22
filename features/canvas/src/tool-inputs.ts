import { z } from 'zod';
import { artboard, bounds, canvasMode, canvasResizePreset, exampleId as sample, id, label, layer } from '@sanaa/contracts';
export const newLayer = layer.extend({ bounds });
export const doc = z.strictObject({ documentId: id });
export const board = doc.extend({ artboardId: id });
export const previewInput = board.extend({ maxSize: z.number().int().min(64).max(1568).default(512) });
export const revision = z.number().int().nonnegative();
export const edit = board.extend({ revision });
const dimensions = artboard.pick({ width: true, height: true }).partial();
export const createInput = z.strictObject({ id, name: label, pageId: id, artboardId: id, mode: canvasMode.optional(),
  preset: canvasResizePreset.exclude(['custom']).optional(), ...dimensions.shape });
export type CreateDocumentInput = z.infer<typeof createInput>;
export const resizeInput = edit.extend({ preset: canvasResizePreset, ...dimensions.shape });
export const target = { documentId: sample, artboardId: sample };
export const change = { ...target, revision: 0 };
export const layerTarget = { ...change, id: sample };
