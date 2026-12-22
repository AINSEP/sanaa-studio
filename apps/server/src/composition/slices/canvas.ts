import { randomUUID } from 'node:crypto';
import { bindCanvas, type CanvasDeps, type CanvasEngineRegistry } from '@sanaa/canvas';
import { createCanvasRepo } from '@sanaa/canvas/sql';
import type { SqlPort } from '@sanaa/contracts';
import { createPaperGeometry } from '@sanaa/vector-paper';

const engines: CanvasEngineRegistry = {
  defaults: { design: 'konva', photo: 'konva', sketch: 'excalidraw' },
  options: [
    { id: 'konva', label: 'Design editor', modes: ['design', 'photo', 'sketch'] },
    { id: 'excalidraw', label: 'Sketch editor', modes: ['sketch', 'design', 'photo'], ink: true },
  ],
};

export function mountCanvas(required: { sql: SqlPort; renderer: CanvasDeps['renderer']; requireImage: CanvasDeps['requireImage']; imageAvailable: CanvasDeps['imageAvailable']; requireFont: CanvasDeps['requireFont'] }): ReturnType<typeof bindCanvas> {
  return bindCanvas({ documents: createCanvasRepo(required.sql), renderer: required.renderer, requireImage: required.requireImage, imageAvailable: required.imageAvailable, requireFont: required.requireFont,
    vector: createPaperGeometry(), engines, nextId: randomUUID });
}
