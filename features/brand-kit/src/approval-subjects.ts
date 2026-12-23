import { lookUp, unread, type ApprovalSubject } from '@sanaa/contracts';
import type { createBrands } from './service.js';

export async function deleteBrand(brands: Pick<ReturnType<typeof createBrands>, 'get'>, { id }: { id: string }): Promise<ApprovalSubject> {
  const kit = await lookUp(() => brands.get({ id }));
  if (!kit) return unread('Delete a brand kit that could not be looked up (ID {id})?', id);
  return { sentence: 'Delete the brand kit {brand}?', values: { brand: kit.name }, covers: ['id', 'revision'] };
}
