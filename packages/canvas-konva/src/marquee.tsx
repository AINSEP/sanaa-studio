import { useRef, useState } from 'react';
import { Rect } from 'react-konva';
import type { Bounds } from '@sanaa/contracts';
import type { CanvasIntent, CanvasPoint } from '@sanaa/canvas/engine';

type Camera = { x: number; y: number; scale: number };
type Drag = { start: CanvasPoint; point: CanvasPoint; additive: boolean };
const boxOf = (start: CanvasPoint, end: CanvasPoint) => ({
  x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(start.x - end.x), height: Math.abs(start.y - end.y),
});

export function useMarquee(camera: Camera, commit: (intent: CanvasIntent) => void) {
  const active = useRef<Drag | undefined>(undefined);
  const [draft, show] = useState<Bounds>();
  return {
    draft,
    begin(start: CanvasPoint, additive: boolean) { active.current = { start, point: start, additive }; },
    move(point: CanvasPoint) {
      if (!active.current) return;
      active.current.point = point;
      show(boxOf(active.current.start, point));
    },
    end() {
      const drag = active.current;
      if (!drag) return;
      active.current = undefined;
      show(undefined);
      const box = boxOf(drag.start, drag.point);
      if (box.width < 3 || box.height < 3) {
        if (!drag.additive) commit({ kind: 'select', ids: [] });
        return;
      }
      commit({ kind: 'marquee', additive: drag.additive, box: { x: (box.x - camera.x) / camera.scale,
        y: (box.y - camera.y) / camera.scale, width: box.width / camera.scale, height: box.height / camera.scale } });
    },
  };
}

export function Marquee({ box }: { box: Bounds }) {
  return <Rect {...box} fill="#665df324" stroke="#665df3" strokeWidth={1} listening={false}/>;
}
