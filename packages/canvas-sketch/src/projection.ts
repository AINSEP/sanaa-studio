import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { ExcalidrawElement, ExcalidrawFreeDrawElement, FileId } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { renderLayerSvg, type CanvasLayerView, type CanvasScene, type CanvasSurface } from '@sanaa/canvas/engine';
import { fileId } from './file-id.js';
import type { TextOutline } from '@sanaa/contracts';
import { textBleed } from './text-bleed.js';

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

function elements(view: CanvasLayerView, options: { frame: CanvasScene; outline?: TextOutline | null; missing?: boolean }): Skeleton[] {
  const { layer } = view;
  const path = layer.content.kind === 'path' ? layer.content : undefined;
  if (path?.ink) return [stroke(view, { points: path.ink, color: path.stroke })];
  if (layer.content.kind === 'group') return [];
  const box = { id: layer.id, type: 'image', fileId: fileId(options.frame, { layerId: layer.id, outline: options.outline, missing: options.missing }), status: 'saved', locked: true, ...geometry(view) } satisfies Skeleton;
  if (layer.content.kind !== 'text' || options.missing) return [box];
  // Lines can run past the box. A second picture with room for them sits on the same centre, so it turns with the layer;
  // the layer's own element keeps the size of the box, for selection, and is not painted.
  const bleed = textBleed(layer.content, view, options.outline);
  return [{ ...box, id: layer.id + ':text', x: box.x - bleed.x, y: box.y - bleed.y, width: box.width + 2 * bleed.x, height: box.height + 2 * bleed.y },
    { ...box, opacity: 0 }];
}

export function project(frame: CanvasScene, options: { outlines?: CanvasSurface['outlines']; missing?: ReadonlySet<string> } = {}) {
  const board = { id: 'canvas-paper', x: 0, y: 0, type: 'rectangle', width: frame.board.width, height: frame.board.height,
    backgroundColor: '#ffffff', strokeColor: 'transparent', fillStyle: 'solid', roughness: 0, locked: true } satisfies Skeleton;
  return convertToExcalidrawElements([board, ...frame.layers.flatMap(view =>
    elements(view, { frame, outline: options.outlines?.[view.layer.id], missing: options.missing?.has(view.layer.id) }))], { regenerateIds: false });
}

export async function paintFiles(input: { frame: CanvasScene; api: ExcalidrawImperativeAPI; asset: CanvasSurface['assetData']; textFontCss?: CanvasSurface['textFontCss']; outlines?: CanvasSurface['outlines']; missing?: ReadonlySet<string>; missingLabel?: string; active(): boolean }) {
  const { frame, api, asset } = input;
  const files = api.getFiles();
  const layers = frame.layers.filter(({ layer }) => layer.content.kind !== 'group' && !(layer.content.kind === 'path' && layer.content.ink));
  // Load sequentially so many large photos cannot all decode into memory at once.
  for (const { layer } of layers) {
    const outline = input.outlines?.[layer.id];
    const missing = input.missing?.has(layer.id);
    const id = fileId(frame, { layerId: layer.id, outline, missing });
    if (files[id]) continue;
    const file = await imageData({ frame, layer, asset, id, outline, missing, missingLabel: input.missingLabel, textFontCss: input.textFontCss });
    if (!input.active()) return;
    if (file) api.addFiles([file]);
  }
}

async function imageData(input: { frame: CanvasScene; layer: CanvasLayerView['layer']; asset: CanvasSurface['assetData']; id: FileId; outline?: TextOutline | null; missing?: boolean; missingLabel?: string; textFontCss?: CanvasSurface['textFontCss'] }) {
  const { layer, asset, id } = input;
  try {
    const url = input.missing ? missingData(input.missingLabel) : layer.content.kind === 'image' ? await asset(layer.content.assetId)
      : await paintedData(input);
    const mimeType = /^data:([^;,]+)/.exec(url)?.[1] as BinaryFileData['mimeType'];
    return { id, mimeType, dataURL: url as BinaryFileData['dataURL'], created: Date.now() };
  } catch (error) {
    // A missing library original must not prevent drawing over other layers.
    if (!(error instanceof Error)) throw error;
  }
}

/** A layer drawn as an SVG picture, with the default typeface embedded for the text that has no outline. */
async function paintedData({ frame, layer, asset, outline, textFontCss }: Parameters<typeof imageData>[0]) {
  // Without its typeface the picture is still drawn, in sans-serif.
  const text = layer.content.kind !== 'text' ? '' : !outline ? layer.content.text
    : typeof outline === 'string' ? '' : outline.lines.map(line => line.text).join('');
  const css = text ? await textFontCss?.(text).catch(() => undefined) : undefined;
  const size = { width: layer.bounds.width * frame.board.width, height: layer.bounds.height * frame.board.height };
  const bleed = layer.content.kind === 'text' ? textBleed(layer.content, size, outline) : undefined;
  const svg = await renderLayerSvg({ board: frame.board, layer, image: asset, text: async () => outline ?? null, css, bleed });
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function missingData(label = 'Missing media') {
  const text = label.replace(/[<>&]/g, '');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#fbe6e4"/><text x="100" y="55" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#862d38">' + text + '</text></svg>');
}
