import { lookUp, unread, type ApprovalSubject } from '@sanaa/contracts';
import type { createFonts } from './service.js';

export async function removeFont(fonts: Pick<ReturnType<typeof createFonts>, 'find'>, { id }: { id: string }): Promise<ApprovalSubject> {
  const font = await lookUp(() => fonts.find(id));
  if (!font) return unread('Remove a font that could not be looked up (ID {id})?', id);
  return { sentence: 'Remove the font {font} from Studio?', values: { font: font.name }, covers: ['id'] };
}
