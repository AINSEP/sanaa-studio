import type { BrandDeps } from './ports.js';
import { createBrands } from './service.js';
import { brandTools } from './tools.js';

export function bindBrands(deps: BrandDeps) {
  const service = createBrands(deps);
  const tools = brandTools(service);
  return { service, tools };
}
