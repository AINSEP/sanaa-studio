import { useEffect, useRef, useState } from 'react';
import type { CanvasViewport } from '@sanaa/contracts';
import type { CanvasPoint } from '@sanaa/canvas/engine';

type Size = { width: number; height: number };
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function projection(input: { view: CanvasViewport; size: Size; board: Size }) {
  const { view, size, board } = input;
  const fit = Math.min(Math.max(1, size.width - 38) / board.width, Math.max(1, size.height - 38) / board.height);
  const scale = fit * view.zoom;
  return { x: size.width / 2 + (view.x - 0.5) * board.width * scale,
    y: size.height / 2 + (view.y - 0.5) * board.height * scale, scale };
}

export function useCamera(input: { viewport: CanvasViewport; size: Size; board: Size; commit(view: CanvasViewport): void }) {
  const [draft, setDraft] = useState<CanvasViewport>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pan = useRef<{ point: CanvasPoint; view: CanvasViewport }>(undefined);
  const { viewport, board } = input;
  const view = draft ?? viewport;
  const frame = projection({ ...input, view });
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (!timer.current && !pan.current) setDraft(undefined); }, [viewport.x, viewport.y, viewport.zoom]);
  function finish(next: CanvasViewport) {
    clearTimeout(timer.current);
    timer.current = undefined;
    input.commit(next);
    setDraft(undefined);
  }
  return {
    ...frame,
    begin(point: CanvasPoint) { pan.current = { point, view }; },
    move(point: CanvasPoint) {
      if (!pan.current) return;
      const { point: start, view: base } = pan.current;
      setDraft({ ...base, x: clamp(base.x + (point.x - start.x) / (board.width * frame.scale), -32, 32),
        y: clamp(base.y + (point.y - start.y) / (board.height * frame.scale), -32, 32) });
    },
    end() { if (pan.current && draft) finish(draft); pan.current = undefined; },
    wheel(point: CanvasPoint, delta: number) {
      const zoom = clamp(view.zoom * Math.exp(-delta * 0.002), 0.25, 8);
      const scale = frame.scale * zoom / view.zoom;
      const next = { zoom,
        x: clamp(view.x + (point.x - input.size.width / 2) * (1 / scale - 1 / frame.scale) / board.width, -32, 32),
        y: clamp(view.y + (point.y - input.size.height / 2) * (1 / scale - 1 / frame.scale) / board.height, -32, 32) };
      clearTimeout(timer.current);
      setDraft(next);
      timer.current = setTimeout(() => finish(next), 160);
    },
  };
}
