import { lazyView } from './shared/lazy-view.js';
import type { SurfaceOptions } from './pages/canvas-surface.js';

export const canvasEngines: SurfaceOptions = {
  konva: lazyView('Konva canvas', () => import('@sanaa/canvas-konva/view'), 'Loading canvas editor…'),
  excalidraw: lazyView('Excalidraw canvas', () => {
    // The package otherwise points at a public CDN. The build emits these package assets locally.
    Object.assign(window, { EXCALIDRAW_ASSET_PATH: new URL('/assets/excalidraw/', window.location.href).href });
    return import('@sanaa/canvas-sketch/view');
  }, 'Loading canvas editor…'),
};
