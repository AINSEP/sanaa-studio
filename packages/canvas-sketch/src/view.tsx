import './sketch.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CaptureUpdateAction } from '@excalidraw/excalidraw';
import { realSketchEditorEngine, type AppState, type ExcalidrawImperativeAPI } from '@jini-ai/canvas/adapters/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { canvasViewport } from '@sanaa/contracts';
import type { CanvasSurface } from '@sanaa/canvas/engine';
import { createSketchEngine } from './index.js';
import { paintFiles, project } from './projection.js';
import { sketchIntent } from './gestures.js';

const { Excalidraw } = realSketchEditorEngine;
const tools = { select: 'selection', draw: 'freedraw', pan: 'hand', erase: 'eraser' } as const;
const never = CaptureUpdateAction.NEVER;
const same = (a: number, b: number) => Math.abs(a - b) < 0.0001;

function fitZoom(props: CanvasSurface, board: { width: number; height: number }) {
  return Math.min(Math.max(1, props.width - 38) / board.width, Math.max(1, props.height - 38) / board.height);
}

function camera(props: CanvasSurface, board: { width: number; height: number }) {
  const fit = fitZoom(props, board);
  const current = props.interaction.viewport;
  const value = Math.min(30, Math.max(0.1, current.zoom * fit));
  return { scrollX: props.width / (2 * value) + (current.x - 0.5) * board.width,
    scrollY: props.height / (2 * value) + (current.y - 0.5) * board.height, zoom: { value: value as AppState['zoom']['value'] } };
}

function readCamera(props: CanvasSurface, board: { width: number; height: number }, next: { scrollX: number; scrollY: number; zoom: AppState['zoom'] }) {
  const expected = camera(props, board);
  if (same(expected.scrollX, next.scrollX) && same(expected.scrollY, next.scrollY) && same(expected.zoom.value, next.zoom.value)) return undefined;
  const zoom = Math.min(8, Math.max(0.25, next.zoom.value / fitZoom(props, board)));
  const x = (next.scrollX - props.width / (2 * next.zoom.value)) / board.width + 0.5;
  const y = (next.scrollY - props.height / (2 * next.zoom.value)) / board.height + 0.5;
  return canvasViewport.safeParse({ zoom, x, y }).data;
}

function useProjection(input: { props: CanvasSurface; api?: ExcalidrawImperativeAPI; frame: ReturnType<ReturnType<typeof createSketchEngine>['render']> }) {
  const { props, api, frame } = input;
  // Only reproject scene elements on authoritative edits, not on selection or pan.
  const mediaKey = [...props.missingMedia ?? []].sort().join(',');
  const missing = useMemo(() => new Set(mediaKey.split(',').filter(Boolean)), [mediaKey]);
  const base = useMemo(() => project(frame, { outlines: props.outlines, missing }), [props.document.revision, props.artboardId, props.outlines, missing]);
  const viewport = camera(props, frame.board);
  useEffect(() => {
    if (!api) return;
    let active = true;
    api.updateScene({ elements: base, captureUpdate: never });
    void paintFiles({ frame, api, active: () => active, outlines: props.outlines, asset: props.assetData, missing, missingLabel: props.missingMediaLabel });
    return () => { active = false; };
  }, [api, base]);
  useEffect(() => {
    if (!api) return;
    api.setActiveTool({ type: tools[props.interaction.sketchTool], locked: true });
  }, [api, props.interaction.sketchTool]);
  useEffect(() => {
    api?.updateScene({ appState: { viewBackgroundColor: '#d6d9e1', ...viewport }, captureUpdate: never });
  }, [api, viewport.scrollX, viewport.scrollY, viewport.zoom.value]);
  const selected = props.interaction.selection.join();
  useEffect(() => {
    api?.updateScene({ appState: { selectedElementIds: Object.fromEntries(selected.split(',').filter(Boolean).map(id => [id, true])) },
      captureUpdate: never });
  }, [api, selected]);
  return base;
}

function useSketchEvents(input: { props: CanvasSurface; engine: ReturnType<typeof createSketchEngine>; api?: ExcalidrawImperativeAPI; frame: ReturnType<ReturnType<typeof createSketchEngine>['render']>; base: readonly ExcalidrawElement[] }) {
  const { props, frame } = input;
  const cameraTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busy = useRef(false);
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => () => clearTimeout(cameraTimer.current), []);
  function apply() {
    requestAnimationFrame(() => {
      const { api, props, frame, base, engine } = latest.current;
      if (!api || busy.current) return;
      const intent = sketchIntent({ base, actual: api.getSceneElementsIncludingDeleted(), board: frame.board, layers: frame.layers, newId: () => crypto.randomUUID() });
      if (intent) {
        busy.current = true;
        void engine.gesture(intent).then(ok => {
          busy.current = false;
          if (!ok) api.updateScene({ elements: latest.current.base, captureUpdate: never });
        });
      }
      const ids = Object.keys(api.getAppState().selectedElementIds).filter(id => base.some(el => el.id === id && !el.locked));
      if (ids.join() !== props.interaction.selection.join()) void engine.gesture({ kind: 'select', ids });
    });
  }
  return {
    apply,
    scroll(scrollX: number, scrollY: number, zoom: AppState['zoom']) {
      const viewport = readCamera(props, frame.board, { scrollX, scrollY, zoom });
      if (!viewport) return;
      clearTimeout(cameraTimer.current);
      cameraTimer.current = setTimeout(() => void input.engine.gesture({ kind: 'viewport', viewport }), 180);
    },

  };
}

function block(event: { preventDefault(): void; stopPropagation(): void }) {
  event.preventDefault();
  event.stopPropagation();
}

function SketchSurface(props: CanvasSurface) {
  const [api, setApi] = useState<ExcalidrawImperativeAPI>();
  const engine = useMemo(() => createSketchEngine({ onIntent: props.onIntent }), [props.onIntent]);
  const frame = engine.render(props);
  const base = useProjection({ props, api, frame });
  const events = useSketchEvents({ props, api, frame, base, engine });
  return <div className="sanaa-sketch" style={{ width: props.width, height: props.height }} onContextMenuCapture={block} onDropCapture={block}
    onKeyDownCapture={event => {
      if (event.key === 'Tab') return;
      block(event);
    }}>
    <Excalidraw excalidrawAPI={setApi} onPointerUp={events.apply} onScrollChange={events.scroll}
      langCode="en" theme="light" zenModeEnabled aiEnabled={false} handleKeyboardGlobally={false} onPaste={() => false}
      UIOptions={{ canvasActions: { clearCanvas: false, export: false, loadScene: false, saveToActiveFile: false, toggleTheme: false } }}/>
  </div>;
}
export default SketchSurface;
