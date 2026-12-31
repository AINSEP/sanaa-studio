import './sketch.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CaptureUpdateAction } from '@excalidraw/excalidraw';
import { realSketchEditorEngine, type AppState, type ExcalidrawImperativeAPI } from '@jini-ai/canvas/adapters/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { canvasViewport } from '@sanaa/contracts';
import type { CanvasSurface } from '@sanaa/canvas/engine';
import { createSketchEngine } from './index.js';
import { paintFiles, project } from './projection.js';
import { createSketchSync } from './sync.js';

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
  const zoom = Math.min(80, Math.max(0.01, next.zoom.value / fitZoom(props, board)));
  const x = (next.scrollX - props.width / (2 * next.zoom.value)) / board.width + 0.5;
  const y = (next.scrollY - props.height / (2 * next.zoom.value)) / board.height + 0.5;
  return canvasViewport.safeParse({ zoom, x, y }).data;
}

type Engine = ReturnType<typeof createSketchEngine>;
type Frame = ReturnType<Engine['render']>;
type Sync = ReturnType<typeof createSketchSync>;

function editing(state: AppState) {
  return !!state.newElement || state.selectedElementsAreBeingDragged || state.isResizing || state.isRotating;
}

function useSync(input: { engine: Engine; api?: ExcalidrawImperativeAPI; frame: Frame }) {
  const latest = useRef(input);
  latest.current = input;
  const { api } = input;
  return useMemo(() => api && createSketchSync({
    scene: { read: () => api.getSceneElementsIncludingDeleted(), editing: () => editing(api.getAppState()),
      write: elements => api.updateScene({ elements, captureUpdate: never }) },
    frame: () => latest.current.frame, send: intent => latest.current.engine.gesture(intent), newId: () => crypto.randomUUID(),
  }), [api]);
}

function useProjection(input: { props: CanvasSurface; api?: ExcalidrawImperativeAPI; frame: Frame; sync?: Sync }) {
  const { props, api, frame, sync } = input;
  // Only reproject scene elements on authoritative edits, not on selection or pan.
  const mediaKey = [...props.missingMedia ?? []].sort().join(',');
  const missing = useMemo(() => new Set(mediaKey.split(',').filter(Boolean)), [mediaKey]);
  const base = useMemo(() => project(frame, { outlines: props.outlines, missing }), [props.document.revision, props.artboardId, props.outlines, missing]);
  const { scrollX, scrollY, zoom: { value } } = camera(props, frame.board);
  // Painting follows a new scene, not every render, and reads the props of the render that made it.
  const latest = useRef({ frame, props, missing });
  latest.current = { frame, props, missing };
  useEffect(() => {
    if (!api) return;
    let active = true;
    sync?.project(base);
    const { frame, props, missing } = latest.current;
    void paintFiles({ frame, api, active: () => active, outlines: props.outlines, textFontCss: props.textFontCss, asset: props.assetData, missing, missingLabel: props.missingMediaLabel });
    return () => { active = false; };
  }, [api, sync, base]);
  useEffect(() => {
    if (!api) return;
    api.setActiveTool({ type: tools[props.interaction.sketchTool], locked: true });
  }, [api, props.interaction.sketchTool]);
  useEffect(() => {
    api?.updateScene({ appState: { viewBackgroundColor: '#d6d9e1', scrollX, scrollY, zoom: { value } }, captureUpdate: never });
  }, [api, scrollX, scrollY, value]);
  const selected = props.interaction.selection.join();
  useEffect(() => {
    api?.updateScene({ appState: { selectedElementIds: Object.fromEntries(selected.split(',').filter(Boolean).map(id => [id, true])) },
      captureUpdate: never });
  }, [api, selected]);
  return base;
}

function useSketchEvents(input: { props: CanvasSurface; engine: Engine; api?: ExcalidrawImperativeAPI; frame: Frame; sync?: Sync; base: readonly ExcalidrawElement[] }) {
  const { props, frame } = input;
  const cameraTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(input);
  latest.current = input;
  useEffect(() => () => clearTimeout(cameraTimer.current), []);
  function apply() {
    input.sync?.release();
    requestAnimationFrame(() => {
      const { api, sync, props, base, engine } = latest.current;
      if (!api) return;
      void sync?.commit();
      const ids = Object.keys(api.getAppState().selectedElementIds).filter(id => base.some(el => el.id === id && !el.locked));
      if (ids.join() !== props.interaction.selection.join()) void engine.gesture({ kind: 'select', ids });
    });
  }
  return {
    apply,
    scroll(scrollX: number, scrollY: number, zoom: AppState['zoom']) {
      // The camera an editor starts with is not one the user chose.
      if (!input.api) return;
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
  const [handle, setApi] = useState<ExcalidrawImperativeAPI>();
  const [loaded, setLoaded] = useState(false);
  // The handle arrives before Excalidraw loads its empty scene over whatever was sent. The first change follows it.
  const api = loaded ? handle : undefined;
  const engine = useMemo(() => createSketchEngine({ onIntent: props.onIntent }), [props.onIntent]);
  const frame = engine.render(props);
  const sync = useSync({ engine, api, frame });
  const base = useProjection({ props, api, frame, sync });
  const events = useSketchEvents({ props, api, frame, base, engine, sync });
  return <div className="sanaa-sketch" data-swallows-keys style={{ width: props.width, height: props.height }} onContextMenuCapture={block} onDropCapture={block}
    onKeyDownCapture={event => {
      if (event.key === 'Tab') return;
      block(event);
    }}>
    <Excalidraw excalidrawAPI={setApi} onChange={() => setLoaded(true)} onPointerUp={events.apply} onScrollChange={events.scroll}
      langCode="en" theme="light" zenModeEnabled aiEnabled={false} handleKeyboardGlobally={false} onPaste={() => false}
      UIOptions={{ canvasActions: { clearCanvas: false, export: false, loadScene: false, saveToActiveFile: false, toggleTheme: false } }}/>
  </div>;
}
export default SketchSurface;
