import { createElement } from 'react';
import type { CanvasSurface } from '@sanaa/canvas/engine';
import { serveSketchAssets } from '@sanaa/canvas-sketch/assets';
import { lazyView } from './shared/lazy-view.js';
import type { SurfaceOptions } from './pages/canvas-surface.js';

export const canvasEngines: SurfaceOptions = {
  konva: lazyView('Konva canvas', async () => {
    const [view] = await Promise.all([import('@sanaa/canvas-konva/view'), import('./default-font.js')]);
    return view;
  }, 'Loading canvas editor…'),
  excalidraw: lazyView('Excalidraw canvas', async () => {
    // The build emits these package assets locally.
    serveSketchAssets(window.location.href);
    const [{ default: Surface }, { defaultFontCss }] = await Promise.all([import('@sanaa/canvas-sketch/view'), import('./default-font.js')]);
    return { default: (props: CanvasSurface) => createElement(Surface, { ...props, textFontCss: defaultFontCss }) };
  }, 'Loading canvas editor…'),
};
