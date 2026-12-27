import { canvasTextLimit, studioLimits } from '@sanaa/contracts';
import { id, pose, rotation, anchor, color, layer } from '@sanaa/contracts';
import { z } from 'zod';
import { newLayer } from './tool-inputs.js';

export const ids = z.array(id).min(1).max(studioLimits.canvasLayers);
export const textInput = z.strictObject({ id, text: z.string().max(canvasTextLimit) });
export const styleInput = z.strictObject({ id, color: color.optional(), fontSize: z.number().positive().optional(), opacity: layer.shape.opacity });
const orderInput = z.strictObject({ id, index: z.number().int().min(0).max(studioLimits.canvasLayers - 1) });
export const flagsInput = z.strictObject({ id, hidden: z.boolean().optional(), locked: z.boolean().optional() });
export const relinkInput = z.strictObject({ id, assetId: id });
export const arrangeMode = z.enum(['left', 'center', 'right', 'top', 'middle', 'bottom', 'distribute-horizontal', 'distribute-vertical']);
export const arrangeInput = z.strictObject({ ids, mode: arrangeMode });
const xy = z.number().min(0).max(1);
const transformInput = z.strictObject({ id, x: xy.optional(), y: xy.optional(), anchor, rotation: rotation.optional() });
const poseInput = z.strictObject({ poses: z.array(pose).min(1).max(studioLimits.canvasLayers) });

export const batchEdit = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), layer: newLayer }),
  transformInput.extend({ kind: z.literal('transform') }),
  poseInput.extend({ kind: z.literal('pose') }),
  textInput.extend({ kind: z.literal('text') }),
  styleInput.extend({ kind: z.literal('style') }),
  orderInput.extend({ kind: z.literal('order') }),
  flagsInput.extend({ kind: z.literal('flags') }),
  relinkInput.extend({ kind: z.literal('relink') }),
  arrangeInput.extend({ kind: z.literal('arrange') }),
  z.strictObject({ kind: z.literal('delete'), ids }),
]);
