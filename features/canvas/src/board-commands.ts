import { Refusal, type Artboard, type Layer } from '@sanaa/contracts';
import type { z } from 'zod';
import { arrange, moveGroup, translate } from './arrange.js';
import { appendLayers, type Change, type Edit } from './edit.js';
import type { batchEdit } from './editor-inputs.js';
import { checkParent, moveIndex, paintOrder, position } from './geometry.js';
import type { CanvasCommand } from './history.js';
import { editable, findLayer, withDescendants } from './layer-state.js';
import type { CanvasDeps } from './ports.js';
import { setColor } from './typography.js';

type Action = z.infer<typeof batchEdit>;
type Kind = Action['kind'];
type Args<K extends Kind> = Extract<Action, { kind: K }>;
type Apply = { [K in Kind]: (board: Artboard, input: Args<K>) => void | Promise<void> };

/** Leaving x and y out keeps the position, which also works for a layer that already hangs off the artboard. */
function place(board: Artboard, layer: Layer, input: { x?: number; y?: number; anchor: Parameters<typeof position>[0]['anchor'] }) {
  const { x, y, anchor } = input;
  if (x === undefined || y === undefined) throw new Refusal('invalid_input', 'Give both x and y, or neither.');
  const moved = position({ x, y, anchor, current: layer.bounds });
  if (layer.content.kind === 'group') moveGroup(board, layer.id, { x: moved.x - layer.bounds.x, y: moved.y - layer.bounds.y });
  else layer.bounds = moved;
}

function appliers(deps: CanvasDeps): Apply {
  return {
    add: (board, input) => addLayer(deps, { board, layer: input.layer }),
    pose(board, { poses }) {
      if (new Set(poses.map(item => item.id)).size !== poses.length) throw new Refusal('invalid_input', 'Each layer can appear only once in a gesture.');
      for (const pose of poses) Object.assign(editable(board, pose.id), pose);
    },
    transform(board, input) {
      const layer = editable(board, input.id);
      if (input.x !== undefined || input.y !== undefined) place(board, layer, input);
      layer.rotation = input.rotation ?? layer.rotation;
    },
    order(board, { id, index }) {
      const layer = editable(board, id);
      board.layers = paintOrder(moveIndex(board.layers, board.layers.indexOf(layer), index));
    },
    flags(board, { id, hidden, locked }) {
      const layer = findLayer(board, id);
      if (hidden !== undefined) layer.hidden = hidden;
      if (locked !== undefined) layer.locked = locked;
    },
    text(board, input) { setContent(board, input); },
    style: setStyle,
    arrange,
    delete: deleteLayers,
    async relink(board, input) {
      const layer = editable(board, input.id);
      if (layer.content.kind !== 'image') throw new Refusal('invalid_input', 'Choose an image layer to relink.');
      await deps.requireImage(input.assetId);
      layer.content.assetId = input.assetId;
    },
  };
}

async function addLayer(deps: CanvasDeps, { board, layer }: { board: Artboard; layer: Layer }) {
  checkParent({ artboard: board, parentId: layer.parentId });
  if (layer.parentId) editable(board, layer.parentId);
  if (layer.content.kind === 'image') await deps.requireImage(layer.content.assetId);
  if (layer.content.kind === 'text' && layer.content.fontId) await deps.requireFont(layer.content.fontId);
  appendLayers(board, [layer]);
}

function setContent(board: Artboard, { id, text }: Args<'text'>) {
  const layer = editable(board, id);
  if (layer.content.kind !== 'text') throw new Refusal('invalid_input', 'Choose a text layer to edit.');
  layer.content.text = text;
}

function setStyle(board: Artboard, { id, color, fontSize, opacity }: Args<'style'>) {
  if (color === undefined && fontSize === undefined && opacity === undefined) throw new Refusal('invalid_input', 'Give color, fontSize or opacity.');
  const layer = editable(board, id);
  if (fontSize !== undefined) {
    if (layer.content.kind !== 'text') throw new Refusal('invalid_input', 'Choose a text layer to set its font size.');
    layer.content.fontSize = fontSize;
  }
  if (color !== undefined) setColor(layer.content, color);
  if (opacity !== undefined) layer.opacity = opacity;
}

function deleteLayers(board: Artboard, { ids }: Args<'delete'>) {
  for (const id of ids) editable(board, id);
  const remove = new Set(withDescendants(board, ids).map(layer => editable(board, layer.id).id));
  board.layers = board.layers.filter(layer => !remove.has(layer.id));
}

export function boardCommands(deps: CanvasDeps, edit: Edit) {
  const actions = appliers(deps);
  const one = <K extends Kind>(kind: K, command: CanvasCommand) =>
    (input: Change & Omit<Args<K>, 'kind'>) => edit(input, board => actions[kind](board, { ...input, kind } as unknown as Args<K>), command);
  return {
    add: one('add', 'layer.add'), pose: one('pose', 'layers.pose'), order: one('order', 'layer.order'),
    transform: one('transform', 'layer.transform'), flags: one('flags', 'layer.flags'), text: one('text', 'layer.text'),
    style: one('style', 'layer.style'),
    deleteLayers: one('delete', 'layers.delete'), relink: one('relink', 'media.relink'), arrange: one('arrange', 'layers.arrange'),
    batch(input: Change & { edits: Action[] }) {
      // Both individual writes and a batch use the same appliers. Publish only after every command succeeds.
      return edit(input, async board => {
        for (const action of input.edits) await applyBatch(actions, { board, action });
      }, 'batch');
    },
    nudge(input: Change & { ids: string[]; dx: number; dy: number }) {
      return edit(input, board => translate(board, input.ids, { x: input.dx / board.width, y: input.dy / board.height }), 'layers.nudge');
    },
  };
}

function applyBatch(actions: Apply, { board, action }: { board: Artboard; action: Action }) {
  // Kind selects the function whose input is the same discriminated member.
  return (actions[action.kind] as (board: Artboard, input: Action) => void | Promise<void>)(board, action);
}
