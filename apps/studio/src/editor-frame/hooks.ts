import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { ModulePath } from '@sanaa/contracts';
import type { EditorDocuments } from '../module-views.js';
import type { StudioApi } from '../shared/api.js';
import { usePageContext, type Session } from '../shared/hooks.js';

/** Open a Library asset in an editor. The tool comes from the module's entry, so the id is not written here. */
export const openInEditor = (session: Session, tool: string, assetId: string) => session.invoke(tool, { assetId });

/** The calls behind the editor bar, one at a time, with a notice when each succeeds. */
export function useDocumentActions(documents: EditorDocuments | undefined, session: Session) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const run = async (tool: string | undefined, input: unknown, done: string) => {
    if (!tool) return;
    setBusy(true);
    if (await session.invoke(tool, input) !== undefined) session.setSuccess(t(done));
    setBusy(false);
  };
  return {
    busy,
    open: (assetId: string) => run(documents?.openTool, { assetId }, 'Opened from the Library.'),
    save: () => run(documents?.saveTool, { id: crypto.randomUUID() }, 'Saved to the Library as a new item.'),
  };
}

/** An editor page has no model of its own to say where the owner is, so its frame does. */
export function useEditorPageContext({ api, route }: { api: StudioApi; route: ModulePath }) {
  usePageContext({ api, route, selected: [], visible: [] });
}
