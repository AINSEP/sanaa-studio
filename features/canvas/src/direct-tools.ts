import { studioLimits } from '@sanaa/contracts';
import { z } from 'zod';
import { canvasInk, canvasInteraction, canvasMode, defineTool, empty, engineId, id, label, pose } from '@sanaa/contracts';
import type { createCanvas } from './service.js';
import { board, change, doc, edit, layerTarget, revision, target } from './tool-inputs.js';

export function directTools(service: ReturnType<typeof createCanvas>) {
  return [
    defineTool({ id: 'canvas.engine.list', risk: 'read', description: 'List installed canvas engines, their supported modes and the default per mode.', input: empty, example: {}, run: service.engines }),
    defineTool({ id: 'canvas.engine.set', usageNotes: "Use the current document revision and pick a compatible mode and engine from canvas.engine.list.", risk: 'write', description: 'Set this document’s rendering engine and/or mode. Omit the engine to use the mode default.', input: doc.extend({ revision, mode: canvasMode.optional(), engine: engineId.optional() }), example: { documentId: target.documentId, revision: 0, mode: 'sketch' }, run: service.engineSet }),
    defineTool({ id: 'canvas.interaction.get', usageNotes: "Use a document and artboard pair from canvas.state.get or the current Canvas page context.", risk: 'read', description: 'Read the active selection, normalized pan and zoom, and sketch tool for an artboard.', input: board, example: target, run: service.getInteraction }),
    defineTool({ id: 'canvas.interaction.set', usageNotes: "Use the current document and artboard IDs and layer IDs from that same artboard.", risk: 'write', description: 'Set the selected layer IDs, normalized pan and zoom or active sketch tool. Omitted fields keep their current values.', input: board.extend(canvasInteraction.partial().shape), example: { ...target, selection: [] }, run: service.setInteraction }),
    defineTool({ id: 'canvas.hit_test', usageNotes: "Use a document and artboard pair from canvas.state.get or the current Canvas page context.", risk: 'read', description: 'Hit-test from the top left in artboard pixels. Return the topmost layer ID and its rotated pixel bounds. Paths, images and text use their layer boxes.', input: board.extend({ x: z.number(), y: z.number() }), example: { ...target, x: 100, y: 100 }, run: service.hit }),
    defineTool({ id: 'canvas.layers.pose', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', description: 'Move, resize and/or rotate layers atomically using normalized top-left bounds and clockwise degrees. The batch is one undo step.', input: edit.extend({ poses: z.array(pose).min(1).max(studioLimits.canvasLayers) }), example: { ...change, poses: [{ id: layerTarget.id, bounds: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, rotation: 0 }] }, run: service.pose }),
    defineTool({ id: 'canvas.ink.edit', usageNotes: "Use the current artboard and revision. Give new strokes fresh IDs and use existing ink layer IDs for remove.", risk: 'write', description: 'Add sketch ink or erase ink layer IDs as one undoable edit. Points are normalized relative to each stroke’s bounds.', input: edit.extend({ strokes: z.array(canvasInk).max(10), remove: z.array(id).max(studioLimits.canvasLayers) }), example: { ...change, strokes: [], remove: [layerTarget.id] }, review: ({ remove }, { caller }) => caller === 'agent' && remove.length > 0, run: service.ink }),
    ...vectorTools(service),
  ];
}

function vectorTools(service: ReturnType<typeof createCanvas>) {
  const operation = edit.extend({ left: id, right: id, id });
  const example = { ...change, left: layerTarget.id, right: target.artboardId, id: target.documentId };
  return [
    defineTool({ id: 'canvas.svg.import', usageNotes: "Use the current artboard and revision from canvas.state.get. Send SVG text, not a file path.", risk: 'write', description: 'Import SVG text as editable groups, paths, shapes and simple text. Supports transforms and inline paint. Reports skipped elements and unsafe attributes.', input: edit.extend({ svg: z.string().min(1).max(96_000), name: label }), example: { ...change, name: 'Mark', svg: '<svg viewBox="0 0 10 10"><rect width="8" height="8"/></svg>' }, run: service.importSvg }),
    defineTool({ id: 'canvas.path.union', usageNotes: "Use two distinct top-level layer IDs on the current artboard and a fresh result layer ID. Read the current revision first.", risk: 'write', description: 'Replace two filled top-level layers with their union. Give the result a new layer ID.', input: operation, example, run: input => service.boolean(input, { operation: 'union' }) }),
    defineTool({ id: 'canvas.path.subtract', usageNotes: "Use two distinct top-level layer IDs on the current artboard and a fresh result layer ID. Read the current revision first.", risk: 'write', description: 'Subtract the right filled layer from the left and replace them with a new path.', input: operation, example, run: input => service.boolean(input, { operation: 'subtract' }) }),
    defineTool({ id: 'canvas.path.intersect', usageNotes: "Use two distinct top-level layer IDs on the current artboard and a fresh result layer ID. Read the current revision first.", risk: 'write', description: 'Replace two filled top-level layers with their intersection.', input: operation, example, run: input => service.boolean(input, { operation: 'intersect' }) }),
  ];
}
