import type { Risk } from '@sanaa/contracts';
import type { FontDeps } from './ports.js';
import { createFonts } from './service.js';
import { fontTools } from './tools.js';

const derived = {
  'fonts.search': 'read', 'fonts.install': 'write', 'fonts.list': 'read', 'fonts.remove': 'irreversible', 'fonts.outline': 'read',
} satisfies Record<string, Risk>;

export function bindFonts(deps: FontDeps) {
  const service = createFonts(deps);
  return { service, tools: fontTools(service), derived };
}
