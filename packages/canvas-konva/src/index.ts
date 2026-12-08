import { createProjectedEngine, type CanvasIntent } from '@sanaa/canvas/engine';

export function createKonvaEngine(required: { onIntent(intent: CanvasIntent): void | Promise<boolean> }) {
  return createProjectedEngine(required);
}
