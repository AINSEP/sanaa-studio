import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { Circle, Group, Line, Path } from 'react-konva';
import { buildPenPath, dragPenHandle, maxPenAnchors, penPathData, penStroke, type CanvasIntent, type CanvasPoint, type PenAnchor } from '@sanaa/canvas/engine';

type Size = { width: number; height: number };
type Camera = CanvasPoint & { scale: number };
type Handle = { index: number; side: 'incoming' | 'outgoing' };
type Drag = Handle & { origin: CanvasPoint; moved?: boolean };
type Draft = { anchors: readonly PenAnchor[]; drag?: Drag };

export function usePen(input: { board: Size; camera: Camera; commit(intent: CanvasIntent): void }) {
  const draft = useRef<Draft>({ anchors: [] });
  const [anchors, show] = useState<readonly PenAnchor[]>([]);
  const update = useCallback((next: Draft) => {
    draft.current = next;
    show(next.anchors);
  }, []);
  const reset = useCallback(() => update({ anchors: [] }), [update]);
  function finish(closed: boolean) {
    const path = buildPenPath(draft.current.anchors, { ...input.board, closed });
    update({ anchors: [] });
    if (path) input.commit({ kind: 'pen', path });
  }
  return {
    anchors, tabIndex: 0,
    start(screen: CanvasPoint) {
      const point = localPoint(screen, input.camera);
      const { anchors: current } = draft.current;
      const action = penTarget(current, point, 7 / input.camera.scale);
      if (action === 'close') { finish(true); return; }
      if (action) { update({ anchors: current, drag: { ...action, origin: screen } }); return; }
      if (!inside(point, input.board) || current.length >= maxPenAnchors) return;
      update({ anchors: [...current, { point }], drag: { index: current.length, side: 'outgoing', origin: screen } });
    },
    move(screen: CanvasPoint, independent: boolean) {
      const { anchors: current, drag } = draft.current;
      if (!drag || (!drag.moved && distance(drag.origin, screen) < 3)) return;
      const point = localPoint(screen, input.camera);
      const next = dragPenHandle(current[drag.index]!, { ...drag, point, independent });
      update({ anchors: current.map((anchor, index) => index === drag.index ? next : anchor), drag: { ...drag, moved: true } });
    },
    end() { draft.current = { anchors: draft.current.anchors }; },
    key(event: KeyboardEvent) {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    },
    reset,
  };
}

function localPoint(point: CanvasPoint, camera: Camera) {
  return { x: (point.x - camera.x) / camera.scale, y: (point.y - camera.y) / camera.scale };
}

function inside(point: CanvasPoint, board: Size) {
  return point.x >= 0 && point.x <= board.width && point.y >= 0 && point.y <= board.height;
}

const distance = (a: CanvasPoint, b: CanvasPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const sides = ['incoming', 'outgoing'] as const;

function penTarget(anchors: readonly PenAnchor[], point: CanvasPoint, radius: number): Handle | 'close' | undefined {
  if (anchors.length > 1 && distance(anchors[0]!.point, point) <= radius) return 'close';
  for (const [index, anchor] of anchors.entries()) {
    for (const side of sides) {
      const target = anchor[side];
      if (target && distance(target, point) <= radius) return { index, side };
    }
  }
}

export function PenPreview({ anchors, scale }: { anchors: readonly PenAnchor[]; scale: number }) {
  if (!anchors.length) return null;
  const tint = '#5b62fd';
  return <Group listening={false}>
    <Path data={penPathData(anchors, false)} stroke={penStroke} strokeWidth={2}/>
    {anchors.map(({ point, incoming, outgoing }, index) => <Group key={index}>
      {[incoming, outgoing].map((handle, side) => handle && <Group key={side}>
        <Line points={[point.x, point.y, handle.x, handle.y]} stroke={tint} strokeWidth={1 / scale}/>
        <Circle {...handle} radius={3 / scale} fill={tint}/>
      </Group>)}
      <Circle {...point} radius={(index ? 3 : 5) / scale} fill="white" stroke={tint} strokeWidth={1.5 / scale}/>
    </Group>)}
  </Group>;
}
