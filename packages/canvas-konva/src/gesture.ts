import type Konva from 'konva';
import { bounds, type CanvasPose } from '@sanaa/contracts';
import { fitTogether, rotate, type CanvasLayerView, type CanvasPoint, type CanvasScene } from '@sanaa/canvas/engine';

export type NodeMap = Map<string, Konva.Group>;
export type Snapshot = { view: CanvasLayerView; node: Konva.Group };
/** `lean` is how far a descendant turns on the board because its group was stretched unevenly. */
type Geometry = { center: CanvasPoint; sx: number; sy: number; angle: number; lean?: number };

export function selectionIds(input: { id?: string; ids: readonly string[]; toggle: boolean }) {
  const { id, ids, toggle } = input;
  if (!id) return [];
  if (!toggle) return ids.includes(id) ? [...ids] : [id];
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
}

export function parentIn(view: CanvasLayerView, scene: CanvasScene, selected: ReadonlySet<string>): string | undefined {
  let id = view.layer.parentId;
  while (id) {
    if (selected.has(id)) return id;
    id = scene.layers.find(item => item.layer.id === id)?.layer.parentId ?? null;
  }
}

export function selectedViews(scene: CanvasScene, ids: readonly string[]) {
  const selected = new Set(ids);
  return scene.layers.filter(view => !view.locked && selected.has(view.layer.id) && !parentIn(view, scene, selected));
}

export function selectedNodes(scene: CanvasScene, options: { ids: readonly string[]; nodes: NodeMap }) {
  return selectedViews(scene, options.ids).flatMap(view => {
    const node = options.nodes.get(view.layer.id);
    return node ? [{ view, node }] : [];
  });
}

function pose(view: CanvasLayerView, options: { scene: CanvasScene; geometry: Geometry; placement: CanvasPoint }) {
  const { geometry: g, scene: { board }, placement } = options;
  const width = view.layer.bounds.width * g.sx, height = view.layer.bounds.height * g.sy;
  const angle = view.layer.rotation + g.angle;
  return { id: view.layer.id, rotation: ((angle % 360) + 540) % 360 - 180,
    bounds: { width, height, x: placement.x / board.width - width / 2, y: placement.y / board.height - height / 2 } };
}

function nodeGeometry({ view, node }: Snapshot): Geometry {
  return { center: node.position(), sx: node.scaleX(), sy: node.scaleY(), angle: node.rotation() - view.rotation };
}

function childGeometry(view: CanvasLayerView, root: CanvasLayerView, g: Geometry): Geometry {
  const local = rotate({ x: view.center.x - root.center.x, y: view.center.y - root.center.y }, -root.rotation);
  const offset = rotate({ x: local.x * g.sx, y: local.y * g.sy }, root.rotation + g.angle);
  const axes = stretched(view.rotation - root.rotation, g);
  const above = stretched(view.ancestorRotation - root.rotation, g);
  return { center: { x: g.center.x + offset.x, y: g.center.y + offset.y },
    sx: axes.sx, sy: axes.sy, angle: axes.lean - above.lean, lean: axes.lean };
}

/** A layer turned inside a stretched group scales along its own axes; the skew a box cannot hold is dropped. */
function stretched(turn: number, { sx, sy }: Geometry) {
  const x = rotate({ x: 1, y: 0 }, turn), y = rotate({ x: 0, y: 1 }, turn);
  const along = { x: x.x * sx, y: x.y * sy };
  const lean = Math.atan2(along.y, along.x) * 180 / Math.PI - turn;
  return { sx: Math.hypot(along.x, along.y), sy: Math.hypot(y.x * sx, y.y * sy), lean: ((lean % 360) + 540) % 360 - 180 };
}

type Placement = { world: CanvasPoint; stored: CanvasPoint; turn: number };
const center = (scene: CanvasScene, box: CanvasPose['bounds']) =>
  ({ x: (box.x + box.width / 2) * scene.board.width, y: (box.y + box.height / 2) * scene.board.height });
function unproject(world: CanvasPoint, parent?: Placement): CanvasPoint {
  if (!parent) return world;
  const offset = rotate({ x: world.x - parent.world.x, y: world.y - parent.world.y }, -parent.turn);
  return { x: parent.stored.x + offset.x, y: parent.stored.y + offset.y };
}

function worldGeometry(scene: CanvasScene, snapshots: readonly Snapshot[]) {
  const roots = new Map(snapshots.map(item => [item.view.layer.id, item]));
  const ids = new Set(roots.keys());
  return scene.layers.map(view => {
    const direct = roots.get(view.layer.id);
    if (direct) return { view, geometry: nodeGeometry(direct), direct: true, frame: view.ancestorRotation };
    const parent = roots.get(parentIn(view, scene, ids) ?? '');
    const geometry = parent ? childGeometry(view, parent.view, nodeGeometry(parent)) : undefined;
    return { view, geometry, direct: false, frame: parent?.view.ancestorRotation ?? 0 };
  });
}

export function snapshotPoses(scene: CanvasScene, snapshots: readonly Snapshot[]): CanvasPose[] {
  const positions = new Map<string, Placement>();
  const moved: { pose: CanvasPose; turn: number }[] = [];
  // Parents precede children. Convert each proposed world center back into stored coordinates after its parent moves.
  for (const { view, geometry, frame } of worldGeometry(scene, snapshots)) {
    const next = resolvePlacement(view, { geometry, positions, scene });
    positions.set(view.layer.id, next.placement);
    if (next.pose) moved.push({ pose: next.pose, turn: frame });
  }
  const boxes = fitTogether(scene.board, moved.map(({ pose, turn }) => ({ bounds: pose.bounds, turn })));
  if (!boxes.every(box => bounds.safeParse(box).success)) return [];
  return moved.map(({ pose }, index) => ({ ...pose, bounds: boxes[index]! }));
}

function resolvePlacement(view: CanvasLayerView, options: { geometry?: Geometry; positions: Map<string, Placement>; scene: CanvasScene }) {
  const { geometry, positions, scene } = options;
  const parent = positions.get(view.layer.parentId ?? '');
  if (!geometry) return { placement: { world: view.center, stored: center(scene, view.layer.bounds), turn: view.rotation } };
  const world = geometry.center;
  const next = pose(view, { scene, geometry, placement: unproject(world, parent) });
  return { pose: next, placement: { world, stored: center(scene, next.bounds), turn: (parent?.turn ?? 0) + next.rotation } };
}

export function previewChildren(scene: CanvasScene, options: { snapshots: readonly Snapshot[]; nodes: NodeMap; reset?: boolean }) {
  for (const { view, geometry, direct } of worldGeometry(scene, options.snapshots)) {
    if (direct || !geometry) continue;
    const node = options.nodes.get(view.layer.id);
    const attrs = options.reset ? { ...view.center, scaleX: 1, scaleY: 1, rotation: view.rotation }
      : { ...geometry.center, scaleX: geometry.sx, scaleY: geometry.sy,
        rotation: view.rotation + parentTurn(scene, view, options.snapshots) + (geometry.lean ?? 0) };
    node?.setAttrs(attrs);
  }
}
function parentTurn(scene: CanvasScene, view: CanvasLayerView, snapshots: readonly Snapshot[]) {
  const roots = new Map(snapshots.map(item => [item.view.layer.id, item]));
  const parent = roots.get(parentIn(view, scene, new Set(roots.keys())) ?? '');
  return parent ? nodeGeometry(parent).angle : 0;
}

export function reset(snapshots: readonly Snapshot[]) {
  for (const { view, node } of snapshots) node.setAttrs({ ...view.center, rotation: view.rotation, scaleX: 1, scaleY: 1 });
}

type Size = { width: number; height: number };
/** A resize stops at the artboard size, which is the most that can be stored. A box already larger may only shrink. */
export function canResize({ board, scale, old, next }: { board: Size; scale: number; old: Size; next: Size }) {
  return (['width', 'height'] as const).every(side => next[side] >= 4 && next[side] <= Math.max(board[side] * scale, old[side]) + 1e-6);
}
