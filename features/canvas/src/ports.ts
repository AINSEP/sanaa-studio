import type { Artboard, Asset, Bounds, CanvasDocument, CanvasEngineList, CanvasInk, CanvasInteraction, CanvasMode, CanvasPose, CanvasViewport, Layer, Records, TextOutline } from '@sanaa/contracts';

import type { PenPath } from './pen.js';
import type { StoredHistory } from './history.js';

export type CanvasExport = { id: string; name: string; artboard: Artboard; documentId: string; revision: number };
export interface CanvasRenderer {
  previewPng(input: { artboard: Artboard; maxSize: number }): Promise<string>;
  exportPng(input: CanvasExport): Promise<Asset>;
  exportSvg(input: CanvasExport): Promise<Asset>;
}
/** A stored document changes only through `commit`, which refuses a stale revision. */
export interface CanvasRepo extends Omit<Records<CanvasDocument>, 'replace'> {
  commit(input: { next: CanvasDocument; expected: number; history: StoredHistory }): Promise<boolean>;
  history(id: string): Promise<StoredHistory>;
}
export type CanvasDeps = { documents: CanvasRepo; renderer: CanvasRenderer; vector: VectorGeometry; engines: CanvasEngineRegistry; nextId(): string; requireImage(id: string): Promise<void>; imageAvailable(id: string): Promise<boolean>; requireFont(id: string): Promise<void> };

export type CanvasIntent =
  | { kind: 'pen'; path: PenPath }
  | { kind: 'move' | 'resize' | 'rotate'; poses: readonly CanvasPose[] }
  | { kind: 'select'; ids: readonly string[] }
  | { kind: 'pick'; id: string; toggle: boolean }
  | { kind: 'marquee'; box: Bounds; additive: boolean }
  | { kind: 'text'; id: string; text: string }
  | { kind: 'viewport'; viewport: CanvasViewport }
  | { kind: 'ink'; strokes: readonly CanvasInk[]; remove: readonly string[] };

export type CanvasFrame = { document: CanvasDocument; artboardId: string };
export type CanvasPoint = { x: number; y: number };
export type CanvasLayerView = { layer: Layer; center: CanvasPoint; width: number; height: number; rotation: number; ancestorRotation: number; locked: boolean };
export type CanvasScene = { documentId: string; board: Artboard; layers: readonly CanvasLayerView[] };

/** Points and reported bounds are artboard pixels. Stored poses are normalized, unrotated layer boxes. */
export interface CanvasEngine {
  render(frame: CanvasFrame): CanvasScene;
  hitTest(point: CanvasPoint): string | undefined;
  bounds(id: string): Bounds | undefined;
  nodeId(layerId: string): string | undefined;
  layerId(nodeId: string): string | undefined;
  gesture(intent: CanvasIntent): Promise<boolean>;
}

export type CanvasSurface = CanvasFrame & {
  interaction: CanvasInteraction;
  pen?: boolean;
  width: number;
  height: number;
  assetUrl(id: string): string;
  missingMedia?: ReadonlySet<string>;
  missingMediaLabel?: string;
  textEditorLabel?: string;
  outlines?: Readonly<Record<string, TextOutline | null>>;
  /** Style rules that embed the default typeface for this text, for an engine that paints text as a picture. */
  textFontCss?(text: string): Promise<string>;
  assetData(id: string): Promise<string>;
  onIntent(intent: CanvasIntent): Promise<boolean>;
};

export type VectorOperation = 'union' | 'subtract' | 'intersect';
export interface VectorGeometry {
  importSvg(input: { svg: string; artboard: Pick<Artboard, 'width' | 'height'> }): { layers: readonly (Pick<Layer, 'bounds' | 'content' | 'rotation' | 'opacity'> & { parent: number | null })[]; skipped: readonly string[] };
  combine(input: { operation: VectorOperation; artboard: Pick<Artboard, 'width' | 'height'>; left: Layer; right: Layer }): Pick<Layer, 'bounds' | 'content'> | null;
}

/** `ink` says the engine has freehand ink tools. */
export type CanvasEngineOption = Omit<CanvasEngineList['options'][number], 'modes'> & { modes: readonly CanvasMode[] };
export type CanvasEngineRegistry = { options: readonly CanvasEngineOption[]; defaults: CanvasEngineList['defaults'] };
