import { folderPage, libraryPage, type Asset, type Folder, type MediaKind } from '@sanaa/contracts';
import type { StudioApi } from './api.js';
import { ReadFailure, readTool, useReadState, type Session } from './hooks.js';

type LibraryScope = { kind?: MediaKind; folderId?: string; query?: string; includePsd?: boolean; trash?: boolean };
type LibraryRead = Pick<Session, 'api' | 'stamp'> & LibraryScope;

export function useLibraryAssets({ api, stamp, pollStamp, trash, ...scope }: LibraryRead & { pollStamp?: number }) {
  return useLibraryPages<Asset>({ api, stamp, pollStamp, id: listTool(scope, trash), schema: libraryPage, scope });
}

/** One page for the Library grid, which has its own paging controls. Pickers need the whole list. */
export function useLibraryPage({ api, stamp, trash, after, ...scope }: LibraryRead & { after?: string }) {
  return useReadState({ api, stamp, id: listTool(scope, trash), args: JSON.stringify({ ...scope, limit: 50, after }), schema: libraryPage });
}

export function useLibraryFolders({ api, stamp }: Pick<Session, 'api' | 'stamp'>) {
  return useLibraryPages<Folder>({ api, stamp, id: 'folder.list', schema: folderPage, scope: {} });
}

function listTool(scope: LibraryScope, trash?: boolean) {
  if (trash) return 'library.trash.list';
  return scope.query ? 'library.find' : 'library.list';
}

type Page<T> = { items: T[]; next?: string };
type Pages<T> = {
  api: StudioApi; stamp: number; pollStamp?: number; id: string; scope: object;
  schema: import('zod').ZodType<Page<T>>;
};

function useLibraryPages<T>({ api, stamp, pollStamp, id, schema, scope }: Pages<T>) {
  const args = JSON.stringify(scope);
  return useReadState({
    api, stamp, pollStamp, id, args, schema,
    load: () => readLibraryPages(async after => {
      const reply = await readTool(api, { id, args: JSON.stringify({ ...scope, limit: 100, after }), schema });
      return schema.parse(reply.value);
    }),
  });
}

export async function readLibraryPages<T>(read: (after?: string) => Promise<Page<T>>): Promise<Page<T>> {
  const items: T[] = [];
  const cursors = new Set<string>();
  let after: string | undefined;
  do {
    const page = await read(after);
    items.push(...page.items);
    after = page.next;
    if (after && cursors.has(after)) throw new ReadFailure('Studio could not read the complete Library list.');
    if (after) cursors.add(after);
  } while (after);
  return { items };
}
