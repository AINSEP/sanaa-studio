import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { ExcalidrawElement, ExcalidrawFreeDrawElement, FileId } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { renderLayerSvg, type CanvasLayerView, type CanvasScene, type CanvasSurface } from '@sanaa/canvas/engine';

export type NativeInk = ExcalidrawFreeDrawElement;
type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number];
const inkColor = '#202126';

function geometry(view: CanvasLayerView) {
  return { x: view.center.x - view.width / 2, y: view.center.y - view.height / 2,
    width: view.width, height: view.height, angle: (view.rotation * Math.PI / 180) as ExcalidrawElement['angle'] };
}

function stroke(view: CanvasLayerView, input: { points: NonNullable<Extract<CanvasLayerView['layer']['content'], { kind: 'path' }>['ink']>; color?: string }): NativeInk {
  const base = { id: view.layer.id, ...geometry(view), strokeColor: input.color ?? inkColor,
    strokeWidth: 1, opacity: 100, fillStyle: 'solid', strokeStyle: 'solid', backgroundColor: 'transparent',
    roundness: null, roughness: 0, seed: 1, version: 1, versionNonce: 0, index: null, isDeleted: false,
    groupIds: [], frameId: null, boundElements: null, updated: 0, link: null, locked: view.locked } as const;
  return { ...base, type: 'freedraw', points: input.points.map(([x, y]) => [x * view.width, y * view.height] as NativeInk['points'][number]),
    pressures: [], simulatePressure: true, lastCommittedPoint: null };
}

function element(view: CanvasLayerView, options: { frame: CanvasScene; outline?: string | null; missing?: boolean }) {
  const { layer } = view;
  const path = layer.content.kind === 'path' ? layer.content : undefined;
  if (path?.ink) return stroke(view, { points: path.ink, color: path.stroke });
  if (layer.content.kind === 'group') return undefined;
  return { id: layer.id, type: 'image', fileId: fileId(options.frame, { layerId: layer.id, outline: options.outline, missing: options.missing }), status: 'saved', locked: true, ...geometry(view) } satisfies Skeleton;
}

function fileId(frame: CanvasScene, { layerId, outline, missing }: { layerId: string; outline?: string | null; missing?: boolean }) {
  const layer = frame.layers.find(view => view.layer.id === layerId)?.layer;
  // Include paint content so an undo or vector replacement cannot reuse a previous bitmap.
  if (missing) return (layerId + '-missing') as FileId;
  if (layer?.content.kind === 'image') return layer.content.assetId as FileId;
  const key = JSON.stringify([layer?.content, layer?.bounds.width, layer?.bounds.height, outline]);
  let hash = 0;
  for (const char of key) hash = Math.imul(hash, 31) + char.charCodeAt(0) | 0;
  return (layerId + '-' + hash) as FileId;
}

export function project(frame: CanvasScene, options: { outlines?: CanvasSurface['outlines']; missing?: ReadonlySet<string> } = {}) {
  const board = { id: 'canvas-paper', x: 0, y: 0, type: 'rectangle', width: frame.board.width, height: frame.board.height,
    backgroundColor: '#ffffff', strokeColor: 'transparent', fillStyle: 'solid', roughness: 0, locked: true } satisfies Skeleton;
  return convertToExcalidrawElements([board, ...frame.layers.flatMap(view => {
    const value = element(view, { frame, outline: options.outlines?.[view.layer.id], missing: options.missing?.has(view.layer.id) });
    return value ? [value] : [];
  })], { regenerateIds: false });
}

export async function paintFiles(input: { frame: CanvasScene; api: ExcalidrawImperativeAPI; asset: CanvasSurface['assetData']; outlines?: CanvasSurface['outlines']; missing?: ReadonlySet<string>; missingLabel?: string; active(): boolean }) {
  const { frame, api, asset } = input;
  const files = api.getFiles();
  const layers = frame.layers.filter(({ layer }) => layer.content.kind !== 'group' && !(layer.content.kind === 'path' && layer.content.ink));
  // Load sequentially so many large photos cannot all decode into memory at once.
  for (const { layer } of layers) {
    const outline = input.outlines?.[layer.id];
    const missing = input.missing?.has(layer.id);
    const id = fileId(frame, { layerId: layer.id, outline, missing });
    if (files[id]) continue;
    const file = await imageData({ frame, layer, asset, id, outline, missing, missingLabel: input.missingLabel });
    if (!input.active()) return;
    if (file) api.addFiles([file]);
  }
}

async function imageData(input: { frame: CanvasScene; layer: CanvasLayerView['layer']; asset: CanvasSurface['assetData']; id: FileId; outline?: string | null; missing?: boolean; missingLabel?: string }) {
  const { frame, layer, asset, id } = input;
  try {
    const url = input.missing ? missingData(input.missingLabel) : layer.content.kind === 'image' ? await asset(layer.content.assetId)
      : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(await renderLayerSvg({ board: frame.board, layer, image: asset, text: async () => input.outline ?? null }));
    const mimeType = /^data:([^;,]+)/.exec(url)?.[1] as BinaryFileData['mimeType'];
    return { id, mimeType, dataURL: url as BinaryFileData['dataURL'], created: Date.now() };
  } catch (error) {
    // A missing library original must not prevent drawing over other layers.
    if (!(error instanceof Error)) throw error;
  }
}

function missingData(label = 'Missing media') {
  const text = label.replace(/[<>&]/g, '');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#fbe6e4"/><text x="100" y="55" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#862d38">' + text + '</text></svg>');
}
