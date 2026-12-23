import { lookUp, unread, type ApprovalSubject } from '@sanaa/contracts';
import type { createLibrary } from './service.js';

export async function trashAsset(library: Pick<ReturnType<typeof createLibrary>, 'get'>, { id }: { id: string }): Promise<ApprovalSubject> {
  const asset = await lookUp(() => library.get(id));
  if (!asset) return unread('Move a Library file that could not be looked up to the trash (ID {id})?', id);
  return { sentence: 'Move the Library file {file} to the trash?', values: { file: asset.name }, covers: ['id'] };
}
