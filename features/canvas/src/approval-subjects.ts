import { lookUp, unread, type ApprovalSubject, type Layer } from '@sanaa/contracts';
import type { BoardRef } from './edit.js';
import { withDescendants } from './layer-state.js';
import type { createCanvas } from './service.js';

type Canvas = Pick<ReturnType<typeof createCanvas>, 'get'>;

async function findBoard(canvas: Canvas, { documentId, artboardId }: BoardRef) {
  const document = await lookUp(() => canvas.get(documentId));
  const board = document?.pages.flatMap(page => page.artboards).find(board => board.id === artboardId);
  return document && board ? { document, board } : undefined;
}

/** The named layers and everything grouped under them, or nothing when one of the IDs is not on the artboard. */
async function findLayers(canvas: Canvas, input: BoardRef, ids: readonly string[]) {
  const found = await findBoard(canvas, input);
  if (!found || !ids.every(id => found.board.layers.some(layer => layer.id === id))) return undefined;
  const layers: Layer[] = withDescendants(found.board, ids);
  return { design: found.document.name, artboard: found.board.name, layers: layers.map(layer => layer.name) };
}

export async function deleteArtboard(canvas: Canvas, input: BoardRef): Promise<ApprovalSubject> {
  const found = await findBoard(canvas, input);
  if (!found) return unread('Delete an artboard that could not be looked up (ID {id})?', input.artboardId);
  return { sentence: 'Delete the artboard {artboard} from the design {design}?',
    values: { artboard: found.board.name, design: found.document.name }, covers: ['documentId', 'artboardId', 'revision'] };
}

export async function deleteLayers(canvas: Canvas, input: BoardRef & { ids: readonly string[] }): Promise<ApprovalSubject> {
  const found = await findLayers(canvas, input, input.ids);
  if (!found) return unread('Delete layers that could not be looked up (artboard ID {id})?', input.artboardId);
  return { sentence: 'Delete these layers from the artboard {artboard} in the design {design}: {layers}?',
    values: found, covers: ['documentId', 'artboardId', 'revision', 'ids'] };
}

type Edit = { kind: string; ids?: readonly string[] };
export async function editBatch(canvas: Canvas, input: BoardRef & { edits: readonly Edit[] }): Promise<ApprovalSubject> {
  const deletes = input.edits.filter(edit => edit.kind === 'delete');
  const found = await findLayers(canvas, input, deletes.flatMap(edit => edit.ids ?? []));
  if (!found) return unread('Change a design in a way that deletes layers that could not be looked up (artboard ID {id})?', input.artboardId);
  const covers = ['documentId', 'artboardId', 'revision'];
  return { sentence: 'Change the artboard {artboard} in the design {design} (changes: {count}), including deleting these layers: {layers}?',
    values: { ...found, count: input.edits.length }, covers: deletes.length === input.edits.length ? [...covers, 'edits'] : covers };
}

export async function editInk(canvas: Canvas, input: BoardRef & { strokes: readonly unknown[]; remove: readonly string[] }): Promise<ApprovalSubject> {
  const found = await findLayers(canvas, input, input.remove);
  if (!found) return unread('Remove ink that could not be looked up (artboard ID {id})?', input.artboardId);
  const covers = ['documentId', 'artboardId', 'revision', 'remove'];
  return { sentence: 'Remove these ink layers from the artboard {artboard} in the design {design}: {layers}?',
    values: found, covers: input.strokes.length ? covers : [...covers, 'strokes'] };
}
