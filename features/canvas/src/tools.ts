import { studioLimits } from '@sanaa/contracts';
import { z } from 'zod';
import { anchor, artboard, canvasResizePreset, defineTool, exampleId as sample, id, label, layerResize, pagination } from '@sanaa/contracts';
import { anchorHelp } from './geometry.js';
import type { createCanvas } from './service.js';

import { editorTools } from './editor/tools.js';
import { directTools } from './direct-tools.js';
import { board, change, createInput, doc, edit, layerTarget, newLayer, previewInput, resizeInput, revision, target } from './tool-inputs.js';

const xy = z.number().min(0).max(1);
const resizePresets = canvasResizePreset.options.join(', ');

function edits(service: ReturnType<typeof createCanvas>) {
  return [
    defineTool({ id: 'canvas.layer.set_font', usageNotes: "Read the current revision and target text layer ID. Use a font ID from fonts.list or null for the default.", risk: 'write', description: 'Use an installed font on a text layer, or send null for the default font. Read fonts.list and the current canvas revision.', input: edit.extend({ id, fontId: id.nullable() }), example: { ...layerTarget, fontId: null }, run: service.setFont }),
    defineTool({ id: 'canvas.artboard.add', usageNotes: "Read the current document revision. Use studio.ids.new for the artboard and any new page. Reuse the page ID for an existing page.", risk: 'write', description: 'Add an artboard to an existing page or create a page with that artboard.', input: doc.extend({ revision, pageId: id, newPageName: label.optional(), artboard: artboard.omit({ layers: true }) }), example: { documentId: sample, revision: 0, pageId: sample, artboard: { id: sample, name: 'Cover', width: 1280, height: 720 } }, run: service.addBoard }),
    defineTool({
      id: 'canvas.artboard.resize_copy', risk: 'write',
      description: `Make a resized copy of an existing design for a story, square post, banner, or poster. Presets are ${resizePresets}. Uses each layer’s resize rules when set, fills full-bleed backgrounds, and otherwise scales layers uniformly with edge-flush pinning.`,
      usageNotes: `Use this to make a version of a design at another size, such as a story version of a poster. Read the source artboard ID and current document revision with canvas.state.get. Choose from ${resizePresets}. For custom, supply width and height in pixels. The copy is added to the source page.`,
      keywords: ['canvas', 'artboard', 'resize', 'resized copy', 'story version', 'square post', 'banner', 'poster'],
      input: resizeInput, example: { ...change, preset: 'story' }, run: service.resizeCopy,
    }),
    defineTool({
      id: 'canvas.artboard.delete', risk: 'write', approval: 'agent',
      description: 'Delete an artboard and its layers in one undoable edit. At least one artboard must remain in the document.',
      usageNotes: 'Use this to remove an unwanted or empty artboard. Read the target artboard ID and the latest document revision with canvas.state.get.',
      input: edit, example: change, run: service.deleteBoard,
    }),
    defineTool({ id: 'canvas.layer.add', usageNotes: "Use the current artboard and document revision. Get layer.id from studio.ids.new. Use null or a real group ID for parentId and real Library or font IDs for linked content.", risk: 'write', description: 'Add an image, text, shape, path or group. Supply artboard-relative bounds and an optional group parent. ' + anchorHelp, input: edit.extend({ layer: newLayer }), example: { ...change, layer: { id: sample, parentId: null, name: 'Title', bounds: { x: 0.1, y: 0.1, width: 0.7, height: 0.2 }, rotation: 0, content: { kind: 'text', text: 'Title', color: '#ffffff' } } }, run: service.add }),
    defineTool({
      id: 'canvas.layer.resize_rules.set', risk: 'write',
      description: 'Set a layer’s pin and scale rules for future resize copies. Send null to restore automatic resizing.',
      usageNotes: 'Read the layer ID and current revision. Use pin as a list of edges or center axes, or an empty list for no pins. Edge gaps scale with the artboard fit factor. Opposite edge pins stretch that axis.',
      input: edit.extend({ id, resize: layerResize.nullable() }), example: { ...layerTarget, resize: { pin: ['left', 'top'], scale: 'fit' } },
      run: service.setResizeRules,
    }),
    defineTool({ id: 'canvas.layer.transform', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', description: 'Move the layer by its anchor and optionally set clockwise rotation in degrees. ' + anchorHelp, input: edit.extend({ id, x: xy, y: xy, anchor, rotation: z.number().min(-360).max(360).optional() }), example: { ...layerTarget, x: 0.5, y: 0.5, anchor: 'centre' }, run: service.transform }),
    defineTool({ id: 'canvas.layer.order', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', description: 'Move a layer to a zero-based index in the artboard stack. Index zero paints first.', input: edit.extend({ id, index: z.number().int().min(0).max(studioLimits.canvasLayers - 1) }), example: { ...layerTarget, index: 0 }, run: service.order }),
  ];
}
export function canvasTools(service: ReturnType<typeof createCanvas>) {
  return [
    defineTool({ id: 'canvas.document.list', usageNotes: "For the next page, use the last returned item’s ID as after.", risk: 'read', description: 'List canvas documents, page and artboard IDs.', input: z.strictObject(pagination), example: {}, run: service.list }),
    defineTool({
      id: 'canvas.document.create', risk: 'write',
      description: 'Create a canvas with an initial page and artboard sized by a named preset or custom pixel dimensions. The default is 1280×720.',
      usageNotes: 'Match the first artboard size to the request. Use story for a story, instagram-square for a square post, or supply both width and height in pixels for a custom poster or other format. Call studio.ids.new with count 3 for the document, first page and first artboard, and keep all three IDs on retry. The new document starts at revision 0.',
      input: createInput, example: { id: sample, name: 'Story', pageId: sample, artboardId: sample, preset: 'story' }, run: service.create,
    }),
    defineTool({ id: 'canvas.state.get', usageNotes: "Use documentId from canvas.document.list or get_page_context. The result supplies current page and artboard IDs and the revision.", risk: 'read', description: 'Read current ordered layers, page IDs, artboard IDs and revision for edits.', input: doc, example: { documentId: sample }, run: input => service.get(input.documentId) }),
    defineTool({ id: 'canvas.layers.list', usageNotes: "Use a document and artboard pair from canvas.state.get or the current Canvas page context.", risk: 'read', description: 'List top-left normalized unrotated bounds, IDs and z-order for all layers on an artboard.', input: board, example: target, run: service.layers }),
    defineTool({ id: 'canvas.layer.find', usageNotes: "Use a document and artboard pair from canvas.state.get or the current Canvas page context.", risk: 'read', description: 'Find layer IDs and top-left normalized unrotated bounds by name or text.', input: board.extend({ query: label }), example: { ...target, query: 'Title' }, run: service.find }),
    defineTool({
      id: 'canvas.artboard.preview', risk: 'read',
      description: 'View a canvas artboard as a PNG preview without saving it to the Library.',
      usageNotes: 'Use the document and artboard IDs from canvas.state.get or get_page_context. Set maxSize to cap the long edge in pixels. The default is 512.',
      input: previewInput, example: target, run: service.preview,
    }),
    defineTool({ id: 'canvas.export.png', usageNotes: "Use a real document and artboard pair. Get a PNG asset ID from studio.ids.new and reuse that ID only for the same export.", risk: 'write', description: 'Export a canvas artboard as a new PNG library asset. Supply a stable result ID.', input: board.extend({ id }), example: { ...target, id: sample }, run: service.exportPng }),
    defineTool({ id: 'canvas.export.svg', usageNotes: "Use a real document and artboard pair. Get an SVG asset ID from studio.ids.new and reuse that ID only for the same export.", risk: 'write', description: 'Export a canvas artboard as a new SVG library asset. Supply a stable result ID.', input: board.extend({ id }), example: { ...target, id: sample }, run: service.exportSvg }),
    defineTool({ id: 'canvas.undo', usageNotes: "Use the current document ID and revision from canvas.state.get. Read canvas.history.list to check which step is available.", risk: 'write', description: 'Restore the preceding canvas state. The current revision is required to avoid undoing someone else’s later edit.', input: doc.extend({ revision }), example: { documentId: sample, revision: 0 }, run: service.undo }),
    ...edits(service), ...directTools(service), ...editorTools(service),
  ];
}
