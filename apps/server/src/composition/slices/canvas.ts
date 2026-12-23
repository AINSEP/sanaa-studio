import { randomUUID } from 'node:crypto';
import { bindCanvas, canvasEditorRegistry, type CanvasDeps } from '@sanaa/canvas';
import { createCanvasRepo } from '@sanaa/canvas/sql';
import type { SqlPort } from '@sanaa/contracts';
import { createPaperGeometry } from '@sanaa/vector-paper';

export function mountCanvas(required: { sql: SqlPort; renderer: CanvasDeps['renderer']; requireImage: CanvasDeps['requireImage']; imageAvailable: CanvasDeps['imageAvailable']; requireFont: CanvasDeps['requireFont'] }): ReturnType<typeof bindCanvas> {
  return bindCanvas({ documents: createCanvasRepo(required.sql), renderer: required.renderer, requireImage: required.requireImage, imageAvailable: required.imageAvailable, requireFont: required.requireFont,
    vector: createPaperGeometry(), engines: canvasEditorRegistry, nextId: randomUUID });
}
