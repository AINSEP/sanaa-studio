import { z } from 'zod';
import { color } from './canvas.js';
import { id, label } from './tools.js';

export const namedColor = z.strictObject({ name: label, color });
export const brandFields = z.strictObject({
  name: label,
  logos: z.array(id).max(240),
  palette: z.array(namedColor).max(240),
  fonts: z.array(id).max(240),
  voice: z.string().trim().max(4_000),
});
export const brand = brandFields.extend({ id, revision: z.number().int().nonnegative() });
export type Brand = z.infer<typeof brand>;
export type BrandFields = z.infer<typeof brandFields>;
export const brandList = z.strictObject({ items: z.array(brand), activeId: id.nullable(), next: id.optional() });
