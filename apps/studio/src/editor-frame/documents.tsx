import { useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { psdMime, type Asset, type CraftEditorPage, type RouteTable } from '@sanaa/contracts';
import { editorDocuments } from '../module-views.js';
import { useCraftAssets } from '../pages/craft-workspace.js';
import { useHostReads, type Session } from '../shared/hooks.js';
import { openInEditor, useDocumentActions } from './hooks.js';

/** An editor page in this Studio that can open a Library picture. */
export type EditorRoute = { path: string; label: string; openTool: string };

export const editorRoutes = (table: RouteTable): EditorRoute[] => table.workspace.flatMap(route => {
  const documents = route.editor && editorDocuments[route.editor.moduleId];
  return documents ? [{ path: route.path, label: route.label, openTool: documents.openTool }] : [];
});

const openable = new Set(['image/png', 'image/jpeg', 'image/webp', psdMime]);
const opens = (asset: Asset) => openable.has(asset.mime);

/** The Library's button for opening the selected picture in an editor. */
export function OpenInEditor({ asset, editors, session, openRoute }: {
  asset: Asset; editors: readonly EditorRoute[]; session: Session; openRoute(path: string): void;
}) {
  const t = useT();
  if (!opens(asset)) return null;
  const openIn = (editor: EditorRoute) => {
    openRoute(editor.path);
    void openInEditor(session, editor.openTool, asset.id);
  };
  return <>{editors.map(editor => <Button key={editor.path} agentHandle={'library-open-in-editor'} onPress={() => openIn(editor)}>
    {t('Open in {editor}', { editor: t(editor.label) })}
  </Button>)}</>;
}

/** Open from Library and Save to Library, in the editor's own bar. */
export function DocumentActions({ site, session }: { site: CraftEditorPage; session: Session }) {
  const documents = editorDocuments[site.moduleId];
  const t = useT();
  const actions = useDocumentActions(documents, session);
  const { read } = useHostReads(session.api, session.refresh);
  const assets = useCraftAssets(read, String(session.stamp), opens);
  if (!documents) return null;
  return <div className="studio-editor-documents">
    <select aria-label={t('Open from Library')} value="" disabled={actions.busy || !assets?.length}
      onChange={event => { void actions.open(event.target.value); }}>
      <option value="">{t('Open from Library')}</option>
      {assets?.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
    </select>
    <Button agentHandle="editor-save-to-library" disabled={actions.busy} onPress={() => { void actions.save(); }}>{t('Save to Library')}</Button>
  </div>;
}
