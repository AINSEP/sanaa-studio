import { toolRisks } from '@sanaa/contracts';
import type { FontDeps } from './ports.js';
import { createFonts } from './service.js';
import { fontTools } from './tools.js';

export function bindFonts(deps: FontDeps) {
  const service = createFonts(deps);
  const tools = fontTools(service);
  return { service, tools, derived: toolRisks(tools) };
}
