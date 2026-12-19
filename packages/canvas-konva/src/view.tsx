import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type Konva from 'konva';
import type { Layer as CanvasLayer } from '@sanaa/contracts';
import { Group, Layer, Line, Rect, Stage, Transformer } from 'react-konva';
import type { CanvasSurface } from '@sanaa/canvas/engine';
import { createKonvaEngine } from './index.js';
import { Drawing } from './drawing.js';
import { useCamera } from './camera.js';
import { previewChildren, reset, selectedNodes, selectionIds, snapshotPoses, type NodeMap, type Snapshot } from './gesture.js';
import { Marquee, useMarquee } from './marquee.js';
import { TextEntry } from './text-entry.js';
import { snap } from './snap.js';
import { PenPreview, usePen } from './pen.js';

type KonvaEvent = Konva.KonvaEventObject<MouseEvent | TouchEvent>;
const move = (node: Konva.Node) => node.getStage()?.getPointerPosition();
const dimension = (previous: number, next: number) => next >= 4 && next <= previous * 20;

export function KonvaSurface(props: CanvasSurface) {
  const engine = useMemo(() => createKonvaEngine({ onIntent: props.onIntent }), [props.onIntent]);
  const scene = engine.render(props);
  const nodes = useRef<NodeMap>(new Map());
  const transformer = useRef<Konva.Transformer>(null);
  const { width, height } = props;
  const camera = useCamera({ viewport: props.interaction.viewport, size: { width, height }, board: scene.board,
    commit: viewport => engine.gesture({ kind: 'viewport', viewport }) });
  const edit = useGestures({ engine, scene, nodes: nodes.current, scale: camera.scale, selection: props.interaction.selection });
  const current = selectedNodes(scene, { ids: props.interaction.selection, nodes: nodes.current });
  const keepRatio = current.length > 1 || current.some(item => item.view.layer.content.kind === 'group');
  useLayoutEffect(() => {
    const items = selectedNodes(scene, { ids: props.interaction.selection, nodes: nodes.current });
    transformer.current?.nodes(items.map(item => item.node));
    transformer.current?.getLayer()?.batchDraw();
  }, [scene, props.interaction.selection]);
  const [editing, editText] = useState<string>();
  const text = props.pen ? undefined : scene.layers.find(view => !view.locked && view.layer.id === editing);
  const commit = (intent: Parameters<typeof engine.gesture>[0]) => void engine.gesture(intent);
  const marquee = useMarquee(camera, commit);
  const pen = usePen({ board: scene.board, camera, commit });
  const { reset: resetPen } = pen;
  useEffect(() => { if (!props.pen) resetPen(); }, [props.pen, resetPen]);
  const activePen = props.pen ? pen : undefined;
  const events = pointerEvents({ edit, camera, marquee, pen: activePen });
  return <>
    <PenViewport pen={activePen}>
      <Stage width={width} height={height} onWheel={events.wheel} onMouseDown={events.start} onMouseMove={events.move}
        onMouseUp={events.end} onMouseLeave={events.end} onTouchStart={events.start} onTouchMove={events.move} onTouchEnd={events.end} onTouchCancel={events.end}>
        <Layer><Group x={camera.x} y={camera.y} scaleX={camera.scale} scaleY={camera.scale}>
          <SceneArt scene={scene} nodes={nodes.current} start={edit.start} editText={editText} surface={props} editing={editing}/>
          <Transformer visible={!props.pen} listening={!props.pen} ref={transformer} flipEnabled={false} keepRatio={keepRatio} rotateAnchorOffset={25}
            enabledAnchors={keepRatio ? ['top-left', 'top-right', 'bottom-left', 'bottom-right'] : undefined}
            boundBoxFunc={(old, next) => dimension(Math.max(width, old.width), next.width) && dimension(Math.max(height, old.height), next.height) ? next : old}
            onTransform={edit.preview} onTransformEnd={edit.transform}/>
          {activePen && <PenPreview anchors={activePen.anchors} scale={camera.scale}/>}
          <Guides guides={edit.guides} board={scene.board} scale={camera.scale}/>
        </Group></Layer>
        {marquee.draft && <Layer listening={false}><Marquee box={marquee.draft}/></Layer>}
      </Stage>
    </PenViewport>
    {text && <TextEntry key={text.layer.id} label={props.textEditorLabel ?? 'Edit layer text'} view={text}
      camera={camera} close={() => editText(undefined)} commit={commit}/>}
  </>;
}

function PenViewport({ pen, children }: { pen?: ReturnType<typeof usePen>; children: ReactNode }) {
  return <div data-canvas-pen={pen?.tabIndex} tabIndex={pen?.tabIndex} onKeyDown={pen?.key}>{children}</div>;
}

function SceneArt({ scene, nodes, start, editText, surface, editing }: {
  scene: SurfaceGestures['scene']; nodes: NodeMap; start(id: string, event: KonvaEvent): void;
  editText(id: string): void; surface: CanvasSurface; editing?: string;
}) {
  function beginText(view: SurfaceGestures['scene']['layers'][number]) {
    if (!surface.pen && !view.locked && view.layer.content.kind === 'text') editText(view.layer.id);
  }
  const { width, height } = scene.board;
  return <>
    <Rect width={width} height={height} fill="white" listening={false}/>
    <Group clipWidth={width} clipHeight={height}>
      {scene.layers.map(view => <Group key={view.layer.id} id={view.layer.id} {...view.center} rotation={view.rotation}
        opacity={layerOpacity(view.layer, scene.board.layers)} listening={!surface.pen && !view.locked} ref={node => { if (node) nodes.set(view.layer.id, node); else nodes.delete(view.layer.id); }}
        onMouseDown={event => start(view.layer.id, event)} onTouchStart={event => start(view.layer.id, event)}
        onDblClick={() => beginText(view)} onDblTap={() => beginText(view)}>
        <Drawing view={view} assetUrl={surface.assetUrl} outline={surface.outlines?.[view.layer.id]}
          missing={surface.missingMedia?.has(view.layer.id)} missingLabel={surface.missingMediaLabel} editing={editing === view.layer.id}/>
      </Group>)}
    </Group>
  </>;
}

function layerOpacity(layer: CanvasLayer, layers: readonly CanvasLayer[]): number {
  const parent = layers.find(item => item.id === layer.parentId);
  return (layer.opacity ?? 1) * (parent ? layerOpacity(parent, layers) : 1);
}

function Guides({ guides, board, scale }: { guides: ReturnType<typeof snap>['guides']; board: { width: number; height: number }; scale: number }) {
  return guides.map(guide => <Line key={guide.axis} listening={false} stroke="#5b62fd" strokeWidth={1 / scale} dash={[4 / scale, 3 / scale]}
    points={guide.axis === 'x' ? [guide.at, 0, guide.at, board.height] : [0, guide.at, board.width, guide.at]}/>);
}

type PointerTools = { edit: ReturnType<typeof useGestures>; camera: ReturnType<typeof useCamera>;
  marquee: ReturnType<typeof useMarquee>; pen?: ReturnType<typeof usePen> };

function startPointer(event: KonvaEvent, tools: PointerTools) {
  const point = move(event.target);
  if (!point) return;
  const button = 'button' in event.evt ? event.evt.button : 0;
  if (button === 1) {
    event.evt.preventDefault();
    tools.camera.begin(point);
    return;
  }
  if (button !== 0) return;
  if (tools.pen) tools.pen.start(point);
  else if (event.target === event.target.getStage()) tools.marquee.begin(point, 'shiftKey' in event.evt && event.evt.shiftKey);
}

function pointerEvents(tools: PointerTools) {
  const { edit, camera, marquee, pen } = tools;
  return {
    start: (event: KonvaEvent) => startPointer(event, tools),
    move(event: KonvaEvent) {
      const point = move(event.target);
      if (!point) return;
      camera.move(point);
      if (pen) pen.move(point, 'altKey' in event.evt && event.evt.altKey);
      else { edit.drag(point); marquee.move(point); }
    },
    end() { camera.end(); edit.drop(); marquee.end(); pen?.end(); },
    wheel(event: Konva.KonvaEventObject<WheelEvent>) {
      event.evt.preventDefault();
      const point = move(event.target);
      if (point) camera.wheel(point, event.evt.deltaY);
    },
  };
}

type SurfaceGestures = { engine: ReturnType<typeof createKonvaEngine>; scene: ReturnType<ReturnType<typeof createKonvaEngine>['render']>;
  nodes: NodeMap; scale: number; selection: readonly string[] };

function useGestures(input: SurfaceGestures) {
  const { scene, engine } = input;
  const latest = useRef(input.selection);
  useLayoutEffect(() => { latest.current = input.selection; }, [input.selection]);
  const [guides, show] = useState<ReturnType<typeof snap>['guides']>([]);
  function select(id: string | undefined, event: KonvaEvent) {
    if ('button' in event.evt && event.evt.button !== 0) return false;
    const toggle = 'shiftKey' in event.evt && (event.evt.shiftKey || event.evt.metaKey || event.evt.ctrlKey);
    const ids = selectionIds({ id, ids: latest.current, toggle });
    if (ids.join() !== latest.current.join()) {
      latest.current = ids;
      void engine.gesture({ kind: 'select', ids });
    }
    return !toggle;
  }
  function snapshots() {
    return selectedNodes(scene, { ids: latest.current, nodes: input.nodes });
  }
  function finish(nodes: Snapshot[], kind: 'move' | 'resize' | 'rotate') {
    const poses = snapshotPoses(scene, nodes);
    previewChildren(scene, { snapshots: nodes, nodes: input.nodes, reset: true });
    reset(nodes);
    if (poses.length) void engine.gesture({ kind, poses });
  }
  const drag = useShapeDrag({ ...input, show, snapshots, finish });
  return {
    guides, select, ...drag,
    start(id: string, event: KonvaEvent) {
      if (!select(id, event)) return;
      const start = move(event.target);
      if (start) drag.begin(start);
    },
    preview() { previewChildren(scene, { snapshots: snapshots(), nodes: input.nodes }); },
    transform() {
      const nodes = snapshots();
      const kind = nodes.some(({ view, node }) => Math.abs(node.rotation() - view.rotation) > 0.01) ? 'rotate' : 'resize';
      finish(nodes, kind);
    },
  };
}

type Point = { x: number; y: number };
function useShapeDrag(input: SurfaceGestures & {
  snapshots(): Snapshot[]; show(guides: ReturnType<typeof snap>['guides']): void; finish(nodes: Snapshot[], kind: 'move'): void;
}) {
  const active = useRef<{ start: Point; scale: number; snapshots: Snapshot[]; moved: boolean }>(undefined);
  return {
    begin(start: Point) {
      active.current = { start, scale: input.scale, snapshots: input.snapshots(), moved: false };
    },
    drag(point: Point) {
      const item = active.current;
      if (!item) return;
      const { snapshots, start, scale } = item;
      const dx = point.x - start.x, dy = point.y - start.y;
      if (!item.moved && Math.hypot(dx, dy) < 3) return;
      item.moved = true;
      const { guides, delta } = snap({ ...input, snapshots, scale, delta: { x: dx / scale, y: dy / scale } });
      for (const { view, node } of snapshots) node.position({ x: view.center.x + delta.x, y: view.center.y + delta.y });
      previewChildren(input.scene, { snapshots, nodes: input.nodes });
      input.show(guides);
    },
    drop() {
      const item = active.current;
      active.current = undefined;
      if (item?.moved) input.finish(item.snapshots, 'move');
      input.show([]);
    },
  };
}

export default KonvaSurface;
