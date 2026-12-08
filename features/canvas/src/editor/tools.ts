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
    defineTool({ id: 'canvas.history.list', risk: 'read', description: 'List undo and redo steps in execution order, newest actionable step first.', input: doc, example: { documentId: exampleId }, run: service.historyList }),
    defineTool({ id: 'canvas.history.undo', risk: 'write', description: 'Undo one whole command or batch. Use canvas.history.list and the latest document revision.', input: documentEdit, example: sampleEdit, run: service.undo }),
    defineTool({ id: 'canvas.history.redo', risk: 'write', description: 'Reapply one undone command or batch at the latest document revision.', input: documentEdit, example: sampleEdit, run: service.redo }),
    defineTool({ id: 'canvas.history.batch', risk: 'write', description: 'Apply an ordered batch of layer edits to one artboard in a single revision and undo step. If any edit fails, none are saved.', input: edit.extend({ edits: z.array(batchEdit).min(1).max(50) }), example: { ...change, edits: [{ kind: 'text', id: exampleId, text: 'Headline' }] }, run: service.batch }),
    defineTool({ id: 'canvas.shortcuts.list', risk: 'read', description: 'List Canvas keyboard shortcuts. Mod means Command or Control. Shift plus an arrow nudges 10 artboard pixels.', input: empty, example: {}, run: () => canvasShortcuts }),
    defineTool({ id: 'canvas.layer.flags', risk: 'write', description: 'Set hidden and/or locked. Group flags also affect descendants. Omit a flag to leave it unchanged.', input: edit.extend(flagsInput.shape), example: { ...layerTarget, locked: true }, run: service.flags }),
    defineTool({ id: 'canvas.layer.text', risk: 'write', description: 'Replace the text of an unlocked text layer in one undo step.', input: edit.extend(textInput.shape), example: { ...layerTarget, text: 'Headline' }, run: service.text }),
    defineTool({ id: 'canvas.media.links', risk: 'read', description: 'Read library image IDs and whether their files are available for the artboard’s layers.', input: board, example: target, run: service.mediaLinks }),
    defineTool({ id: 'canvas.media.relink', risk: 'write', description: 'Relink an image layer to an available library image ID. Use library.find to find a replacement. Undo restores the previous ID.', input: edit.extend(relinkInput.shape), example: { ...layerTarget, assetId: exampleId }, run: service.relink }),
    ...selectionTools(service),
  ];
}

function selectionTools(service: Service) {
  const box = z.strictObject({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() });
  const nudge = z.number().int().min(-4096).max(4096);
  return [
    defineTool({ id: 'canvas.clipboard.get', risk: 'read', description: 'Get the number of layers in the local Canvas clipboard.', input: empty, example: {}, run: service.clipboardGet }),
    defineTool({ id: 'canvas.layers.copy', risk: 'write', description: 'Copy layers and group descendants to the local Canvas clipboard.', input: board.extend({ ids }), example: { ...target, ...selected }, run: service.copy }),
    defineTool({ id: 'canvas.layers.paste', risk: 'write', description: 'Paste the Canvas clipboard into this artboard, preserving library image IDs and creating new layer IDs.', input: edit, example: change, run: service.paste }),
    defineTool({ id: 'canvas.layers.duplicate', risk: 'write', description: 'Duplicate layers and group descendants with fresh IDs. The clipboard is unchanged.', input: many, example: { ...change, ...selected }, run: service.duplicate }),
    defineTool({ id: 'canvas.layers.delete', risk: 'write', description: 'Delete unlocked layers and their group descendants. The command can be undone.', input: many, example: { ...change, ...selected }, run: service.deleteLayers }),
    defineTool({ id: 'canvas.layers.nudge', risk: 'write', description: 'Move unlocked layers together by artboard pixels. The common movement is limited by the artboard edges.', input: many.extend({ dx: nudge, dy: nudge }), example: { ...change, ...selected, dx: 1, dy: 0 }, run: service.nudge }),
    defineTool({ id: 'canvas.layers.arrange', risk: 'write', description: 'Align (at least two layers) or evenly distribute the gaps (at least three) using unrotated bounds. Layers must have the same parent.', input: edit.extend(arrangeInput.shape), example: { ...change, ...selected, mode: 'left' }, run: service.arrange }),
    defineTool({ id: 'canvas.interaction.select_all', risk: 'write', description: 'Select every visible unlocked layer on the artboard.', input: board, example: target, run: service.selectAll }),
    defineTool({ id: 'canvas.interaction.marquee', risk: 'write', description: 'Select visible unlocked layers fully inside a rectangle in artboard pixels. Additive mode preserves the previous selection.', input: board.extend({ box, additive: z.boolean().default(false) }), example: { ...target, box: { x: 0, y: 0, width: 500, height: 300 } }, run: service.marquee }),
  ];
}
