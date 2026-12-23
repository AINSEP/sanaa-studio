import { effectiveFlags } from './layer-state.js';
import { bounds, vectorPath, canvasInk, canvasViewport, pose, Refusal, type Artboard, type Layer } from '@sanaa/contracts';
import type { CanvasEngine, CanvasFrame, CanvasIntent, CanvasLayerView, CanvasPoint, CanvasScene } from './ports.js';

export function rotate(point: CanvasPoint, degrees: number): CanvasPoint {
  const angle = degrees * Math.PI / 180;
  return { x: point.x * Math.cos(angle) - point.y * Math.sin(angle), y: point.x * Math.sin(angle) + point.y * Math.cos(angle) };
}

export function layerBox(board: Artboard, layer: Layer) {
  const { x, y, width, height } = layer.bounds;
  return { x: x * board.width, y: y * board.height, width: width * board.width, height: height * board.height };
}

function sceneLayers(board: Artboard) {
  const result: CanvasLayerView[] = [];
  const visit = (parent: string | null, project: (p: CanvasPoint) => CanvasPoint, angle: number) => {
    for (const layer of board.layers.filter(item => item.parentId === parent)) {
      const { hidden, locked } = effectiveFlags(board, layer);
      if (hidden) continue;
      const box = layerBox(board, layer);
      const base = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const center = project(base);
      const rotation = angle + layer.rotation;
      result.push({ layer, center, width: box.width, height: box.height, rotation, ancestorRotation: angle, locked });
      // Group children are stored in artboard coordinates, not relative to the parent.
      if (layer.content.kind === 'group') visit(layer.id, p => {
        const offset = rotate({ x: p.x - base.x, y: p.y - base.y }, rotation);
        return { x: center.x + offset.x, y: center.y + offset.y };
      }, rotation);
    }
  };
  visit(null, p => p, 0);
  return result;
}

/** Turn a layer's world center back into its stored center: the inverse of the group rotations above. */
export function storedCenter(board: Artboard, options: { view: CanvasLayerView; world: CanvasPoint }): CanvasPoint {
  const { view, world } = options;
  const box = layerBox(board, view.layer);
  const offset = rotate({ x: world.x - view.center.x, y: world.y - view.center.y }, -view.ancestorRotation);
  return { x: box.x + box.width / 2 + offset.x, y: box.y + box.height / 2 + offset.y };
}

export function outline(view: CanvasLayerView) {
  const { center, width, height, rotation } = view;
  const unit = rotate({ x: 1, y: 0 }, rotation);
  const w = Math.abs(unit.x) * width + Math.abs(unit.y) * height;
  const h = Math.abs(unit.y) * width + Math.abs(unit.x) * height;
  return { x: center.x - w / 2, y: center.y - h / 2, width: w, height: h };
}

function covers(view: CanvasLayerView, point: CanvasPoint) {
  const local = rotate({ x: point.x - view.center.x, y: point.y - view.center.y }, -view.rotation);
  const x = local.x * 2 / view.width, y = local.y * 2 / view.height;
  const content = view.layer.content;
  if (content.kind === 'shape' && content.shape === 'ellipse') return x * x + y * y <= 1;
  return Math.abs(x) <= 1 && Math.abs(y) <= 1;
}

/** Shared scene projection keeps the editor, read tools and swappable engines in the same coordinate system. */
export function createProjectedEngine(required: { onIntent(intent: CanvasIntent): void | Promise<boolean> }): CanvasEngine {
  let scene: CanvasScene | undefined;
  const known = (id: string) => scene?.layers.some(view => view.layer.id === id) ?? false;
  function render({ document, artboardId }: CanvasFrame) {
    const board = document.pages.flatMap(page => page.artboards).find(item => item.id === artboardId);
    if (!board) throw new Refusal('not_found', 'Artboard not found.');
    scene = { documentId: document.id, board, layers: sceneLayers(board) };
    return scene;
  }
  return {
    render,
    hitTest: point => scene?.layers.findLast(view => !view.locked && covers(view, point))?.layer.id,
    bounds(id) {
      const view = scene?.layers.find(item => item.layer.id === id);
      return view && outline(view);
    },
    nodeId: id => known(id) ? id : undefined,
    layerId: id => known(id) ? id : undefined,
    async gesture(intent) {
      if (!scene || !validGesture(intent, known)) return false;
      return (await required.onIntent(intent)) ?? true;
    },
  };
}

function validGesture(intent: CanvasIntent, known: (id: string) => boolean) {
  if (intent.kind === 'pen') return bounds.safeParse(intent.path.bounds).success && vectorPath.safeParse(intent.path.content).success;
  return validEditGesture(intent, known);
}

function validEditGesture(intent: Exclude<CanvasIntent, { kind: 'pen' }>, known: (id: string) => boolean) {
  switch (intent.kind) {
    case 'marquee': return Object.values(intent.box).every(Number.isFinite);
    case 'text': return known(intent.id) && intent.text.length <= 1000;
    case 'select': return intent.ids.every(known);
    case 'pick': return known(intent.id);
    case 'viewport': return canvasViewport.safeParse(intent.viewport).success;
    case 'ink': return intent.remove.every(known) && intent.strokes.every(stroke => canvasInk.safeParse(stroke).success);
    default: return intent.poses.length > 0 && intent.poses.every(value => known(value.id) && pose.safeParse(value).success);
  }
}
