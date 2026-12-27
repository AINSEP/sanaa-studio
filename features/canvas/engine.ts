export { createProjectedEngine, layerBox, rotate, storedCenter } from './src/engine.js';
export { fitTogether } from './src/arrange.js';
export type { CanvasEngine, CanvasEngineOption, CanvasEngineRegistry, CanvasFrame, CanvasIntent, CanvasLayerView,
  CanvasPoint, CanvasScene, CanvasSurface } from './src/ports.js';
export { renderSvg, renderLayerSvg } from './src/svg.js';
export type { OutlineLine, ResolveText } from './src/svg.js';
export { effectiveFlags } from './src/layer-state.js';
export { canvasLayerColors, fitImageBounds, newLayerBounds } from './src/layer-defaults.js';
export { buildPenPath, dragPenHandle, maxPenAnchors, penPathData, penStroke } from './src/pen.js';
export type { PenAnchor, PenPath } from './src/pen.js';
export type { CanvasEditorId } from './src/editor-registry.js';
