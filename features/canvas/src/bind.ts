import type { CanvasDeps } from './ports.js';
import { canvasRisk } from './risk.js';
import { createCanvas } from './service.js';
import { canvasTools } from './tools.js';
export function bindCanvas(deps: CanvasDeps) {
  const service = createCanvas(deps);
  return { service, tools: canvasTools(service), derived: canvasRisk };
}
