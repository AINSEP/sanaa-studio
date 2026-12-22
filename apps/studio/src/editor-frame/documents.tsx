import { useCallback } from 'react';
import { useT } from '@jini-ai/ui';
import { isNativeCraftAsset, type Asset, type CraftEditorPage, type RouteTable } from '@sanaa/contracts';
import type { EditorDocuments } from '../module-views.js';
import { useCraftAssets } from '../pages/craft-workspace.js';
import { useHostReads, type Session } from '../shared/hooks.js';
import { invokeInEditor, unreadyEditor, type useDocumentActions } from './hooks.js';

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

/** Open from Library and Save to Library, in the editor's own bar. */
export function DocumentActions({ documents, session, actions }: {
  documents: EditorDocuments | undefined; session: Session; actions: ReturnType<typeof useDocumentActions>;
}) {
  const t = useT();
  const { read } = useHostReads(session.api, session.refresh);
  const accepts = useCallback((asset: Asset) => documents !== undefined && opens(documents, asset), [documents]);
  const assets = useCraftAssets(read, String(session.stamp), accepts);
  if (!documents) return null;
  return <div className="studio-editor-documents">
    <select aria-label={t('Open from Library')} value="" disabled={actions.busy || !assets?.length}
      onChange={event => { void actions.open(event.target.value); }}>
      <option value="">{t('Open from Library')}</option>
      {assets?.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
    </select>
    <button type="button" data-agent-element="editor.save-to-library" disabled={actions.busy} onClick={() => { void actions.save(); }}>{t('Save to Library')}</button>
  </div>;
}
