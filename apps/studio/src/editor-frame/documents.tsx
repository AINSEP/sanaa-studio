import { useCallback, useEffect, useRef } from 'react';
import { useT } from '@jini-ai/ui';
import { isNativeCraftAsset, type Asset, type RouteTable } from '@sanaa/contracts';
import type { EditorDocuments } from '../module-views.js';
import { useCraftAssets } from '../pages/craft-workspace.js';
import { useHostReads, type Session } from '../shared/hooks.js';
import { invokeInEditor, unreadyEditor, type useDocumentActions } from './hooks.js';
import { publishLibrary } from './library.js';

export type EditorsByModule = Readonly<Record<string, EditorDocuments>>;

/** An editor page in this Studio that can open a Library picture. */
export type EditorRoute = { path: string; label: string; moduleId: string } & Pick<EditorDocuments, 'openTool' | 'accepts' | 'projects'>;

/** `documents` is composed by the app, by module. This folder imports no module's code. */
export const editorRoutes = (table: RouteTable, byModule: EditorsByModule): EditorRoute[] => table.workspace.flatMap(route => {
  const documents = route.editor && byModule[route.editor.moduleId];
  return documents ? [{ path: route.path, label: route.label, moduleId: route.editor!.moduleId, openTool: documents.openTool, accepts: documents.accepts, projects: documents.projects }] : [];
});

const opens = ({ accepts, projects }: Pick<EditorDocuments, 'accepts' | 'projects'>, asset: Asset) =>
  accepts.includes(asset.mime) || (projects !== undefined && isNativeCraftAsset(asset, projects));

/** The Library's button for opening the selected file in an editor that reads it. */
export function OpenInEditor({ asset, editors, session, openRoute }: {
  asset: Asset; editors: readonly EditorRoute[]; session: Session; openRoute(path: string): void;
}) {
  const t = useT();
  const openIn = (editor: EditorRoute) => {
    openRoute(editor.path);
    void invokeInEditor(session, { moduleId: editor.moduleId }, { tool: editor.openTool, input: { assetId: asset.id }, unready: t(unreadyEditor) });
  };
  return <>{editors.filter(editor => opens(editor, asset)).map(editor => <button key={editor.path} type="button" data-agent-element="library.open-in-editor" onClick={() => openIn(editor)}>
    {t('Open in {editor}', { editor: t(editor.label) })}
  </button>)}</>;
}

/** Gives the shell this editor's Open from Library and Save to Library while its frame is mounted. */
export function LibraryPublisher({ moduleId, documents, session, actions }: {
  moduleId: string; documents: EditorDocuments; session: Session; actions: ReturnType<typeof useDocumentActions>;
}) {
  const { read } = useHostReads(session.api, session.refresh);
  const accepts = useCallback((asset: Asset) => opens(documents, asset), [documents]);
  const assets = useCraftAssets(read, String(session.stamp), { accepts });
  const latest = useRef(actions);
  latest.current = actions;
  const { busy } = actions;
  const createLabel = documents.create?.label;
  useEffect(() => publishLibrary(moduleId, {
    create: createLabel === undefined ? undefined : { label: createLabel, run: () => { void latest.current.create(); } },
    busy, incomplete: assets?.incomplete, files: (assets ?? []).map(({ id, name, createdAt }) => ({ id, name, createdAt })),
    open: id => { void latest.current.open(id); }, save: () => { void latest.current.save(); },
  }), [moduleId, busy, assets, createLabel]);
  return null;
}
