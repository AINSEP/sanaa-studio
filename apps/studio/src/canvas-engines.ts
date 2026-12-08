import { lazy } from 'react';
import type { SurfaceOptions } from './pages/canvas-surface.js';

export const canvasEngines: SurfaceOptions = {
  konva: lazy(() => import('@sanaa/canvas-konva/view')),
  excalidraw: lazy(() => {
    // The package otherwise points at a public CDN. The build emits these package assets locally.
    Object.assign(window, { EXCALIDRAW_ASSET_PATH: new URL('/assets/excalidraw/', window.location.href).href });
    return import('@sanaa/canvas-sketch/view');
  }),
};
