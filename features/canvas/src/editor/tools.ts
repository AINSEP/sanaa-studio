import { canvasShortcuts, defineTool, empty, exampleId } from '@sanaa/contracts';
import { z } from 'zod';
import { arrangeInput, batchEdit, flagsInput, ids, relinkInput, textInput } from '../editor-inputs.js';
import type { createCanvas } from '../service.js';
import { board, change, doc, edit, layerTarget, revision, target } from '../tool-inputs.js';

type Service = ReturnType<typeof createCanvas>;
const sampleEdit = { documentId: exampleId, revision: 0 };
const documentEdit = doc.extend({ revision });
const many = edit.extend({ ids });
const selected = { ids: [exampleId] };

export function editorTools(service: Service) {
  return [
    defineTool({ id: 'canvas.history.list', usageNotes: "Use the current documentId from Canvas context or canvas.document.list.", risk: 'read', description: 'List undo and redo steps in execution order, newest actionable step first.', input: doc, example: { documentId: exampleId }, run: service.historyList }),
    defineTool({ id: 'canvas.history.undo', usageNotes: "Use the current document ID and revision from canvas.state.get. Read canvas.history.list to check which step is available.", risk: 'write', description: 'Undo one whole command or batch. Use canvas.history.list and the latest document revision.', input: documentEdit, example: sampleEdit, run: service.undo }),
    defineTool({ id: 'canvas.history.redo', usageNotes: "Use the current document ID and revision from canvas.state.get. Read canvas.history.list to check which step is available.", risk: 'write', description: 'Reapply one undone command or batch at the latest document revision.', input: documentEdit, example: sampleEdit, run: service.redo }),
    defineTool({ id: 'canvas.history.batch', usageNotes: "Use one artboard and its current document revision for the whole list. Use existing layer IDs for edits and fresh IDs for additions. Resolve linked image IDs from Library.", risk: 'write', description: 'Apply an ordered batch of layer edits to one artboard in a single revision and undo step. If any edit fails, none are saved.', input: edit.extend({ edits: z.array(batchEdit).min(1).max(50) }), example: { ...change, edits: [{ kind: 'text', id: exampleId, text: 'Headline' }] }, review: ({ edits }, { caller }) => caller === 'agent' && edits.some(edit => edit.kind === 'delete'), run: service.batch }),
    defineTool({ id: 'canvas.shortcuts.list', risk: 'read', description: 'List Canvas keyboard shortcuts. Mod means Command or Control. Shift plus an arrow nudges 10 artboard pixels.', input: empty, example: {}, run: () => canvasShortcuts }),
    defineTool({ id: 'canvas.layer.flags', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', description: 'Set hidden and/or locked. Group flags also affect descendants. Omit a flag to leave it unchanged.', input: edit.extend(flagsInput.shape), example: { ...layerTarget, locked: true }, run: service.flags }),
    defineTool({ id: 'canvas.layer.text', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', description: 'Replace the text of an unlocked text layer in one undo step.', input: edit.extend(textInput.shape), example: { ...layerTarget, text: 'Headline' }, run: service.text }),
    defineTool({ id: 'canvas.media.links', usageNotes: "Use a document and artboard pair from canvas.state.get or the current Canvas page context.", risk: 'read', description: 'Read library image IDs and whether their files are available for the artboard’s layers.', input: board, example: target, run: service.mediaLinks }),
    defineTool({ id: 'canvas.media.relink', usageNotes: "Read the current revision and image-layer ID, then use an available image asset ID from library.find.", risk: 'write', description: 'Relink an image layer to an available library image ID. Use library.find to find a replacement. Undo restores the previous ID.', input: edit.extend(relinkInput.shape), example: { ...layerTarget, assetId: exampleId }, run: service.relink }),
    ...selectionTools(service),
  ];
}

function selectionTools(service: Service) {
  const box = z.strictObject({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() });
  const nudge = z.number().int().min(-4096).max(4096);
  return [
    defineTool({ id: 'canvas.clipboard.get', risk: 'read', description: 'Get the number of layers in the local Canvas clipboard.', input: empty, example: {}, run: service.clipboardGet }),
    defineTool({ id: 'canvas.layers.copy', usageNotes: "Use the current document and artboard IDs and layer IDs from that same artboard.", risk: 'write', description: 'Copy layers and group descendants to the local Canvas clipboard.', input: board.extend({ ids }), example: { ...target, ...selected }, run: service.copy }),
    defineTool({ id: 'canvas.layers.paste', usageNotes: "Check canvas.clipboard.get first, then use the destination artboard and current document revision. Paste creates fresh layer IDs.", risk: 'write', description: 'Paste the Canvas clipboard into this artboard, preserving library image IDs and creating new layer IDs.', input: edit, example: change, run: service.paste }),
    defineTool({ id: 'canvas.layers.duplicate', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', description: 'Duplicate layers and group descendants with fresh IDs. The clipboard is unchanged.', input: many, example: { ...change, ...selected }, run: service.duplicate }),
    defineTool({ id: 'canvas.layers.delete', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', approval: 'agent', description: 'Delete unlocked layers and their group descendants. The command can be undone.', input: many, example: { ...change, ...selected }, run: service.deleteLayers }),
    defineTool({ id: 'canvas.layers.nudge', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', description: 'Move unlocked layers together by artboard pixels. The common movement is limited by the artboard edges.', input: many.extend({ dx: nudge, dy: nudge }), example: { ...change, ...selected, dx: 1, dy: 0 }, run: service.nudge }),
    defineTool({ id: 'canvas.layers.arrange', usageNotes: "Read the latest revision with canvas.state.get. Resolve all target layer IDs on the same artboard with canvas.layers.list or canvas.layer.find.", risk: 'write', description: 'Align (at least two layers) or evenly distribute the gaps (at least three) using unrotated bounds. Layers must have the same parent.', input: edit.extend(arrangeInput.shape), example: { ...change, ...selected, mode: 'left' }, run: service.arrange }),
    defineTool({ id: 'canvas.interaction.select_all', usageNotes: "Use a document and artboard pair from canvas.state.get or the current Canvas page context.", risk: 'write', description: 'Select every visible unlocked layer on the artboard.', input: board, example: target, run: service.selectAll }),
    defineTool({ id: 'canvas.interaction.marquee', usageNotes: "Use a document and artboard pair from canvas.state.get or the current Canvas page context.", risk: 'write', description: 'Select visible unlocked layers fully inside a rectangle in artboard pixels. Additive mode preserves the previous selection.', input: board.extend({ box, additive: z.boolean().default(false) }), example: { ...target, box: { x: 0, y: 0, width: 500, height: 300 } }, run: service.marquee }),
  ];
}
