import { z } from 'zod';
import { folderPage, libraryPage, type Asset, type Folder, type MediaKind, type ModuleViewHost } from '@sanaa/contracts';
import { isUnusableReply, type StudioApi } from './api.js';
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

export type AssetProblem = { code: string; message: string; errorId?: string };
type ReadPage = { items: Asset[]; next?: string } | { problem: AssetProblem };

export async function readAssetPage(read: ModuleViewHost['read'], kind?: MediaKind, after?: string): Promise<ReadPage> {
  const input = { kind, limit: 100, after };
  try {
    const result = read.outcome ? await read.outcome('library.list', input)
      : { ok: true as const, value: await read('library.list', input) };
    if (result && !result.ok) return { problem: result };
    const data = pickerPage.safeParse(result?.value).data;
    if (!data) return { problem: { code: 'invalid_input', message: 'The local server sent a reply Studio could not use.' } };
    return { items: data.items, next: data.next ?? undefined };
  } catch (error) {
    if (isUnusableReply(error)) return { problem: { code: error.code, message: error.message } };
    return { problem: { code: 'disconnected', message: 'Studio could not reach the local server.' } };
  }
}

const pickerPage = libraryPage.extend({ next: z.string().nullish() });
