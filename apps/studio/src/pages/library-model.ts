import { useState } from 'react';
import { useAddressTab } from '../shell/address.js';
import { asset, folder, libraryCounts, type Asset } from '@sanaa/contracts';
import { useT } from '@jini-ai/ui';
import { field, listResponse, optionalId } from '../shared/controls.js';
import { usePageContext, type Session, useReadState } from '../shared/hooks.js';

const assetsSchema = listResponse(asset);
export const libraryTabs = ['all', 'images', 'videos', 'trash'] as const;
export type LibraryTab = typeof libraryTabs[number];
const mediaKinds = { all: undefined, images: 'image', videos: 'video', trash: undefined } as const;
const foldersSchema = listResponse(folder);
export function useLibrary(session: Session, useTHook = useT) {
  const t = useTHook();
  const [query, setQuery] = useState('');
  const [selected, select] = useState<string>();
  const [folderId, chooseFolder] = useState<string>();
  const [tab, setTab] = useAddressTab({ route: '/library', ids: libraryTabs, initial: 'all' });
  const trash = tab === 'trash';
  const [after, nextPage] = useState<string>();
  // The tab can change under us (Back, the View menu), so paging and selection are dropped wherever it came from.
  const [shownTab, showTab] = useState(tab);
  if (shownTab !== tab) {
    showTab(tab);
    nextPage(undefined);
    select(undefined);
  }
  const scope = { folderId, query: query || undefined };
  const args = assetsArgs({ scope, tab, after });
  const { api, stamp, invoke } = session;
  const assetsRead = useReadState<{ items: Asset[]; next?: string }>({ api, id: libraryReadId({ trash, query }), args, schema: assetsSchema, stamp }), assets = assetsRead.value;
  const countsRead = useReadState({ api, id: 'library.counts', args: JSON.stringify(scope), schema: libraryCounts, stamp }), counts = countsRead.value;
  const foldersRead = useReadState({ api, id: 'folder.list', args: '{}', schema: foldersSchema, stamp }), folders = foldersRead.value?.items ?? [];
  useLibraryContext({ api, selected, folderId, shown: [...folders, ...(assets?.items ?? [])] });
  const page = (cursor?: string) => { nextPage(cursor); select(undefined); };
  return { failures: [assetsRead, countsRead, foldersRead], loading: assetsRead.loading, t, assets, folders, selected, select, folderId, trash, tab, counts, query, after, page,
    setTab,
    chooseFolder: (id?: string) => { chooseFolder(id); nextPage(undefined); select(undefined); },
    setQuery: (value: string) => { setQuery(value); nextPage(undefined); select(undefined); },
    importFile: (data: FormData) => importFile({ session, data, folderId, t }),
    createFolder: (data: FormData) => invoke('folder.create', { id: crypto.randomUUID(), name: field(data, 'name'), parentId: optionalId(data, 'parentId') }),
    renameFolder: (data: FormData) => invoke('folder.rename', { id: field(data, 'folderId'), name: field(data, 'name') }),
    moveFolder: (data: FormData) => invoke('folder.move', { id: field(data, 'folderId'), parentId: optionalId(data, 'parentId') }),
    rename: (data: FormData) => invoke('asset.rename', { id: selected, name: field(data, 'name') }),
    move: (data: FormData) => invoke('asset.move', { id: selected, folderId: optionalId(data, 'folderId') }),
    discard: () => invoke('asset.trash', { id: selected }),
    restore: () => invoke('asset.restore', { id: selected }),
  };
}

/** What the grid asks for. PSDs are pictures to their owner, though not images a page or a canvas layer can draw. */
function assetsArgs({ scope, tab, after }: { scope: object; tab: LibraryTab; after?: string }) {
  return JSON.stringify({ ...scope, kind: mediaKinds[tab], includePsd: tab === 'images' || undefined, after });
}

/** Tells the assistant what the Library shows. */
function useLibraryContext({ api, selected, folderId, shown }: { api: Session['api']; selected?: string; folderId?: string; shown: { id: string }[] }) {
  usePageContext({ api, route: '/library', selected: selected ? [selected] : [], scope: { folderId: folderId ?? null }, visible: shown.map(value => value.id) });
}

function libraryReadId(input: { trash: boolean; query: string }) {
  if (input.trash) return 'library.trash.list';
  return input.query ? 'library.find' : 'library.list';
}

async function importFile({ session, data, folderId, t }: { session: Session; data: FormData; folderId?: string; t: ReturnType<typeof useT> }) {
  const file = data.get('file');
  if (!(file instanceof File) || !file.size) return;
  const { invoke } = session;
  try {
    const { uploadId } = await session.api.stage(file);
    await invoke('asset.import', { id: uploadId, uploadId, name: assetName(file.name), folderId: folderId ?? null });
  } catch (error) {
    session.setNotice(error instanceof Error ? error.message : t('This file could not be imported.'));
  }
}

export function assetName(original: string) {
  if (original.length <= 160) return original;
  const extension = /\.[a-z0-9]{1,16}$/i.exec(original)?.[0] ?? '';
  return original.slice(0, 160 - extension.length) + extension;
}
