import { z } from 'zod';
import { canvasInk, canvasInteraction, canvasMode, defineTool, empty, engineId, id, label, pose } from '@sanaa/contracts';
import type { createCanvas } from './service.js';
import { board, change, doc, edit, layerTarget, revision, target } from './tool-inputs.js';

export function directTools(service: ReturnType<typeof createCanvas>) {
  return [
    defineTool({ id: 'canvas.engine.list', risk: 'read', description: 'List installed canvas engines, their supported modes and the default per mode.', input: empty, example: {}, run: service.engines }),
    defineTool({ id: 'canvas.engine.set', risk: 'write', description: 'Set this document’s rendering engine and/or mode. Omit the engine to use the mode default.', input: doc.extend({ revision, mode: canvasMode.optional(), engine: engineId.optional() }), example: { documentId: target.documentId, revision: 0, mode: 'sketch' }, run: service.engineSet }),
    defineTool({ id: 'canvas.interaction.get', risk: 'read', description: 'Read the active selection, normalized pan and zoom, and sketch tool for an artboard.', input: board, example: target, run: service.getInteraction }),
    defineTool({ id: 'canvas.interaction.set', risk: 'write', description: 'Set the selected layer IDs, normalized pan and zoom or active sketch tool. Omitted fields keep their current values.', input: board.extend(canvasInteraction.partial().shape), example: { ...target, selection: [] }, run: service.setInteraction }),
    defineTool({ id: 'canvas.hit_test', risk: 'read', description: 'Hit-test from the top left in artboard pixels. Return the topmost layer ID and its rotated pixel bounds. Paths, images and text use their layer boxes.', input: board.extend({ x: z.number(), y: z.number() }), example: { ...target, x: 100, y: 100 }, run: service.hit }),
    defineTool({ id: 'canvas.layers.pose', risk: 'write', description: 'Move, resize and/or rotate layers atomically using normalized top-left bounds and clockwise degrees. The batch is one undo step.', input: edit.extend({ poses: z.array(pose).min(1).max(150) }), example: { ...change, poses: [{ id: layerTarget.id, bounds: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, rotation: 0 }] }, run: service.pose }),
    defineTool({ id: 'canvas.ink.edit', risk: 'write', description: 'Add sketch ink or erase ink layer IDs as one undoable edit. Points are normalized relative to each stroke’s bounds.', input: edit.extend({ strokes: z.array(canvasInk).max(10), remove: z.array(id).max(150) }), example: { ...change, strokes: [], remove: [layerTarget.id] }, run: service.ink }),
    ...vectorTools(service),
  ];
}

function vectorTools(service: ReturnType<typeof createCanvas>) {
  const operation = edit.extend({ left: id, right: id, id });
  const example = { ...change, left: layerTarget.id, right: target.artboardId, id: target.documentId };
  return [
    defineTool({ id: 'canvas.svg.import', risk: 'write', description: 'Import simple SVG text as editable path layers. Supports groups and solid paths or basic shapes, not scripts, resources, transforms or stylesheets.', input: edit.extend({ svg: z.string().min(1).max(96_000), name: label }), example: { ...change, name: 'Mark', svg: '<svg viewBox="0 0 10 10"><rect width="8" height="8"/></svg>' }, run: service.importSvg }),
    defineTool({ id: 'canvas.path.union', risk: 'write', description: 'Replace two filled top-level layers with their union. Give the result a new layer ID.', input: operation, example, run: input => service.boolean(input, { operation: 'union' }) }),
    defineTool({ id: 'canvas.path.subtract', risk: 'write', description: 'Subtract the right filled layer from the left and replace them with a new path.', input: operation, example, run: input => service.boolean(input, { operation: 'subtract' }) }),
    defineTool({ id: 'canvas.path.intersect', risk: 'write', description: 'Replace two filled top-level layers with their intersection.', input: operation, example, run: input => service.boolean(input, { operation: 'intersect' }) }),
  ];
}
