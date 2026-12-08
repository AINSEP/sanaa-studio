import { createProjectedEngine, type CanvasIntent } from '@sanaa/canvas/engine';

export function createSketchEngine(required: { onIntent(intent: CanvasIntent): void | Promise<boolean> }) {
  return createProjectedEngine(required);
}
