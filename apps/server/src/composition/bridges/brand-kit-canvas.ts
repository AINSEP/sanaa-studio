import type { BrandCanvas } from '@sanaa/brand-kit';
import type { mountCanvas } from '../slices/canvas.js';

export function brandCanvas(canvas: ReturnType<typeof mountCanvas>): BrandCanvas {
  return { apply: canvas.service.applyStyle };
}
