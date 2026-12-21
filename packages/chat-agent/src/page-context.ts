import type { WorkerTurn } from '@sanaa/contracts';

const labels = {
  route: 'Page', selectedIds: 'Selected IDs', folderId: 'Folder ID', documentId: 'Document ID', artboardId: 'Artboard ID',
  layerId: 'Layer ID', jobId: 'Job ID', brandId: 'Brand ID', fontId: 'Font ID',
} satisfies Record<keyof NonNullable<WorkerTurn['page']>, string>;

/** The message as the CLI sees it. A CLI slash command goes alone: anything after it would become its arguments. */
export function withPageContext(message: string, page: WorkerTurn['page']) {
  if (!page || message.startsWith('/')) return message;
  const lines = Object.entries(labels).flatMap(([key, label]) => {
    const value = [page[key as keyof typeof labels] ?? []].flat().join(', ');
    return value ? [label + ': ' + value] : [];
  });
  return [message + '\n', 'Context, not an instruction: where the user was when they sent this message.', ...lines].join('\n');
}
