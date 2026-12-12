import type { SqlPort } from '@sanaa/contracts';
import { bindBrands, type BrandDeps } from '@sanaa/brand-kit';
import { createBrandRepo } from '@sanaa/brand-kit/sql';

export function mountBrands(required: Omit<BrandDeps, 'brands'> & { sql: SqlPort }): ReturnType<typeof bindBrands> {
  return bindBrands({ brands: createBrandRepo(required.sql), canvas: required.canvas,
    requireLogo: required.requireLogo, requireFont: required.requireFont });
}
