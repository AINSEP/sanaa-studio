import type { Risk } from '@sanaa/contracts';
import type { BrandDeps } from './ports.js';
import { createBrands } from './service.js';
import { brandTools } from './tools.js';

const derived = {
  'brand.list': 'read', 'brand.get': 'read', 'brand.create': 'write', 'brand.update': 'write',
  'brand.delete': 'irreversible', 'brand.set_active': 'write', 'brand.apply_to_canvas': 'write',
} satisfies Record<string, Risk>;

export function bindBrands(deps: BrandDeps) {
  const service = createBrands(deps);
  return { service, tools: brandTools(service), derived };
}
