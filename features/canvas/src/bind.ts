import { toolRisks } from '@sanaa/contracts';
import type { CanvasDeps } from './ports.js';
import { createCanvas } from './service.js';
import { canvasTools } from './tools.js';
export function bindCanvas(deps: CanvasDeps) {
  const service = createCanvas(deps);
  const tools = canvasTools(service);
  return { service, tools, derived: toolRisks(tools) };
}
