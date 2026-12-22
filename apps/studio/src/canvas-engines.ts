import { serveSketchAssets } from '@sanaa/canvas-sketch/assets';
import { lazyView } from './shared/lazy-view.js';
import type { SurfaceOptions } from './pages/canvas-surface.js';

export const canvasEngines: SurfaceOptions = {
  konva: lazyView('Konva canvas', () => import('@sanaa/canvas-konva/view'), 'Loading canvas editor…'),
  excalidraw: lazyView('Excalidraw canvas', () => {
    // The build emits these package assets locally.
    serveSketchAssets(new URL('/assets/excalidraw/', window.location.href).href);
    return import('@sanaa/canvas-sketch/view');
  }, 'Loading canvas editor…'),
};
