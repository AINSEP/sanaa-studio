import { Refusal, type CanvasInteraction, type Layer } from '@sanaa/contracts';
import { editable } from './layer-state.js';
import type { BoardRef, Change, Edit } from './edit.js';

type Style = { color?: string; fontId?: string };
type Deps = { edit: Edit; requireFont(id: string): Promise<void> };

export function changeFont(deps: Deps) {
  return (input: Change & { id: string; fontId: string | null }) => deps.edit(input, async board => {
    const layer = editable(board, input.id);
    if (layer.content.kind !== 'text') throw new Refusal('invalid_input', 'Select a text layer to set its font.');
    if (input.fontId) {
      await deps.requireFont(input.fontId);
      layer.content.fontId = input.fontId;
    } else delete layer.content.fontId;
  }, 'layer.set_font');
}

export function applyStyle(deps: Deps & { selection(input: BoardRef): Promise<CanvasInteraction> }) {
  return async (input: Change & Style & { layerIds?: string[] }) => {
    const ids = input.layerIds ?? (await deps.selection(input)).selection;
    return deps.edit(input, async board => {
      if (!ids.length) throw new Refusal('invalid_input', 'Select one or more artboard layers before applying a style.');
      const layers = [...new Set(ids)].map(id => editable(board, id));
      if (input.fontId && layers.some(layer => layer.content.kind === 'text')) await deps.requireFont(input.fontId);
      let changed = false;
      for (const layer of layers) if (styleLayer(layer.content, input)) changed = true;
      if (!changed) throw new Refusal('invalid_input', 'The selected layers have no applicable style changes.');
    }, 'layer.style');
  };
}

function styleLayer(content: Layer['content'], style: Style) {
  let changed = false;
  if (content.kind === 'text' && style.fontId && content.fontId !== style.fontId) {
    content.fontId = style.fontId;
    changed = true;
  }
  return applyColor(content, style.color) || changed;
}
function applyColor(content: Layer['content'], color?: string) {
  if (!color) return false;
  if (content.kind === 'text' || content.kind === 'shape') {
    if (content.color === color) return false;
    content.color = color;
    return true;
  }
  return content.kind === 'path' && stylePath(content, color);
}

function stylePath(content: Extract<Layer['content'], { kind: 'path' }>, color: string) {
  if (content.fill !== null && content.fill !== color) { content.fill = color; return true; }
  if (content.fill === null && content.stroke && content.stroke !== color) { content.stroke = color; return true; }
  return false;
}

/** The one colour of a layer. A vector path paints its fill, or its stroke when the stroke is all it has. */
export function setColor(content: Layer['content'], color: string) {
  if (content.kind === 'text' || content.kind === 'shape') content.color = color;
  else if (content.kind === 'path') {
    if (content.fill === null && content.stroke) content.stroke = color;
    else content.fill = color;
  } else throw new Refusal('invalid_input', 'Only text, shape and path layers have a color.');
}
