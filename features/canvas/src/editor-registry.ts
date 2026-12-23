import type { CanvasEngineRegistry } from './ports.js';

const options = [
  { id: 'konva', label: 'Design editor', modes: ['design', 'photo', 'sketch'] },
  { id: 'excalidraw', label: 'Sketch editor', modes: ['sketch', 'design', 'photo'], ink: true },
] as const satisfies CanvasEngineRegistry['options'];

export type CanvasEditorId = typeof options[number]['id'];

export const canvasEditorRegistry = {
  defaults: { design: 'konva', photo: 'konva', sketch: 'excalidraw' },
  options,
} satisfies CanvasEngineRegistry & { defaults: Record<keyof CanvasEngineRegistry['defaults'], CanvasEditorId> };
