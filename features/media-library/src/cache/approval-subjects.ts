import type { ApprovalSubject } from '@sanaa/contracts';

export function clearCache({ kind }: { kind: string }): ApprovalSubject {
  if (kind === 'all') return { sentence: 'Clear all cached media files?', values: {}, covers: ['kind'] };
  return { sentence: 'Clear this part of the media cache: {kind}?', values: { kind }, covers: ['kind'] };
}
