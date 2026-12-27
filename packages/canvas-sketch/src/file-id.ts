import type { CanvasScene } from '@sanaa/canvas/engine';
import type { TextOutline } from '@sanaa/contracts';
import type { FileId } from '@excalidraw/excalidraw/element/types';

/** Excalidraw caches bitmaps by this id, so it covers everything that changes how a layer is painted. */
export function fileId(frame: CanvasScene, { layerId, outline, missing }: { layerId: string; outline?: TextOutline | null; missing?: boolean }) {
  const layer = frame.layers.find(view => view.layer.id === layerId)?.layer;
  // Include paint content so an undo or vector replacement cannot reuse a previous bitmap.
  if (missing) return (layerId + '-missing') as FileId;
  if (layer?.content.kind === 'image') return layer.content.assetId as FileId;
  // Layer bounds are fractions, so the artboard size is part of the painted pixels.
  const key = JSON.stringify([layer?.content, layer?.bounds.width, layer?.bounds.height, frame.board.width, frame.board.height, outline]);
  let hash = 0;
  for (const char of key) hash = Math.imul(hash, 31) + char.charCodeAt(0) | 0;
  return (layerId + '-' + hash) as FileId;
}
