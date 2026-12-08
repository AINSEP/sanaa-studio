import { z } from 'zod';
import { anchor, artboard, canvasMode, defineTool, exampleId as sample, id, label, layer, pagination } from '@sanaa/contracts';
import { anchorHelp } from './geometry.js';
import type { createCanvas } from './service.js';

import { editorTools } from './editor/tools.js';
import { directTools } from './direct-tools.js';
import { board, change, doc, edit, layerTarget, revision, target } from './tool-inputs.js';

const xy = z.number().min(0).max(1);

function edits(service: ReturnType<typeof createCanvas>) {
  return [
    defineTool({ id: 'canvas.layer.set_font', risk: 'write', description: 'Use an installed font on a text layer, or send null for the default font. Read fonts.list and the current canvas revision.', input: edit.extend({ id, fontId: id.nullable() }), example: { ...layerTarget, fontId: null }, run: service.setFont }),
    defineTool({ id: 'canvas.artboard.add', risk: 'write', description: 'Add an artboard to an existing page or create a page with that artboard.', input: doc.extend({ revision, pageId: id, newPageName: label.optional(), artboard: artboard.omit({ layers: true }) }), example: { documentId: sample, revision: 0, pageId: sample, artboard: { id: sample, name: 'Cover', width: 1280, height: 720 } }, run: service.addBoard }),
    defineTool({ id: 'canvas.layer.add', risk: 'write', description: 'Add an image, text, shape, path or group. Supply artboard-relative bounds and an optional group parent. ' + anchorHelp, input: edit.extend({ layer }), example: { ...change, layer: { id: sample, parentId: null, name: 'Title', bounds: { x: 0.1, y: 0.1, width: 0.7, height: 0.2 }, rotation: 0, content: { kind: 'text', text: 'Title', color: '#ffffff' } } }, run: service.add }),
    defineTool({ id: 'canvas.layer.transform', risk: 'write', description: 'Move the layer by its anchor and optionally set clockwise rotation in degrees. ' + anchorHelp, input: edit.extend({ id, x: xy, y: xy, anchor, rotation: z.number().min(-360).max(360).optional() }), example: { ...layerTarget, x: 0.5, y: 0.5, anchor: 'centre' }, run: service.transform }),
    defineTool({ id: 'canvas.layer.order', risk: 'write', description: 'Move a layer to a zero-based index in the artboard stack. Index zero paints first.', input: edit.extend({ id, index: z.number().int().min(0).max(149) }), example: { ...layerTarget, index: 0 }, run: service.order }),
  ];
}
export function canvasTools(service: ReturnType<typeof createCanvas>) {
  return [
    defineTool({ id: 'canvas.document.list', risk: 'read', description: 'List canvas documents, page and artboard IDs.', input: z.strictObject(pagination), example: {}, run: service.list }),
    defineTool({ id: 'canvas.document.create', risk: 'write', description: 'Create a canvas with an initial page and artboard. Supply stable request IDs.', input: z.strictObject({ id, name: label, pageId: id, artboardId: id, mode: canvasMode.optional() }), example: { id: sample, name: 'Cover', pageId: sample, artboardId: sample }, run: service.create }),
    defineTool({ id: 'canvas.state.get', risk: 'read', description: 'Read current ordered layers, page IDs, artboard IDs and revision for edits.', input: doc, example: { documentId: sample }, run: input => service.get(input.documentId) }),
    defineTool({ id: 'canvas.layers.list', risk: 'read', description: 'List top-left normalized unrotated bounds, IDs and z-order for all layers on an artboard.', input: board, example: target, run: service.layers }),
    defineTool({ id: 'canvas.layer.find', risk: 'read', description: 'Find layer IDs and top-left normalized unrotated bounds by name or text.', input: board.extend({ query: label }), example: { ...target, query: 'Title' }, run: service.find }),
    defineTool({ id: 'canvas.export.png', risk: 'write', description: 'Export a canvas artboard as a new PNG library asset. Supply a stable result ID.', input: board.extend({ id }), example: { ...target, id: sample }, run: service.exportPng }),
    defineTool({ id: 'canvas.undo', risk: 'write', description: 'Restore the preceding canvas state. The current revision is required to avoid undoing someone else’s later edit.', input: doc.extend({ revision }), example: { documentId: sample, revision: 0 }, run: service.undo }),
    ...edits(service), ...directTools(service), ...editorTools(service),
  ];
}
