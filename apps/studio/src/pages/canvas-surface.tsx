import { Suspense, useLayoutEffect, useRef, useState, type DragEvent, type ComponentType } from 'react';
import type { CanvasEditorId, CanvasSurface } from '@sanaa/canvas/engine';

export type SurfaceOptions = Readonly<Record<CanvasEditorId, ComponentType<CanvasSurface>>>;
type SurfaceProps = Omit<CanvasSurface, 'width' | 'height'>;

export function CanvasStage({ Editor, surface, loading, dropSvg, svgError, label }: {
  Editor: ComponentType<CanvasSurface>; surface: SurfaceProps; loading: string; label: string; svgError: string; dropSvg(file: File, message: string): Promise<void>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = host.current!;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  function drop(event: DragEvent) {
    event.preventDefault();
    const file = event.dataTransfer.files.item(0);
    if (file) void dropSvg(file, svgError);
  }
  return <div className="canvas-viewport" ref={host} tabIndex={surface.pen ? -1 : 0} aria-label={label} onPointerDown={focusStage} onDragOver={enableFileDrop} onDropCapture={drop}>
    <Suspense fallback={<p role="status">{loading}</p>}>
      {/* A fresh editor for each artboard: a stroke that is still unsaved must never be sent to the next one. */}
      {size.width > 40 && size.height > 40 && <Editor key={surface.artboardId} {...size} {...surface}/>}
    </Suspense>
  </div>;
}

function focusStage(event: React.PointerEvent<HTMLDivElement>) {
  if (event.target instanceof HTMLTextAreaElement) return;
  const pen = event.currentTarget.querySelector<HTMLElement>('[data-canvas-pen]');
  (pen ?? event.currentTarget).focus({ preventScroll: true });
}

function enableFileDrop(event: DragEvent) {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
}
