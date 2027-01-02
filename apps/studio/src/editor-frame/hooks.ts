import { useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { z } from 'zod';
import type { EditorDocument, ModulePath } from '@sanaa/contracts';
import type { EditorDocuments } from '../module-views.js';
import type { StudioApi } from '../shared/api.js';
import { usePageContext, type Session } from '../shared/hooks.js';
import { editorClaims } from './claims.js';
import { createInLibrary } from './create.js';
import { keepExport } from './exports.js';

export const unreadyEditor = 'The editor in this tab is not ready. Wait for it to load and try again.';

/** The module whose editor a tool is about to use, and the tab's claim on it. */
export type EditorUse = { moduleId: string; claims?: Pick<typeof editorClaims, 'claim'> };

/** Run a tool that uses a module's editor, on this tab's editor. `undefined` when it did not run. */
export async function invokeInEditor(session: Pick<Session, 'invoke' | 'setNotice'>, { moduleId, claims = editorClaims }: EditorUse,
  call: { tool: string; input: unknown; unready: string }) {
  if (!await claims.claim(moduleId)) return void session.setNotice(call.unready);
  return session.invoke(call.tool, call.input);
}

const filed = z.object({ resultAssetIds: z.array(z.string()).min(1) });
/** What a save says about the file it kept, such as metadata it could not remove. */
const remarks = z.object({ notices: z.array(z.string()) });

/** The calls a reload makes: file the open project, then open that item again. */
export function reloadCalls({ moduleId, documents, session, unready }: {
  moduleId: string; documents: EditorDocuments; session: Pick<Session, 'invoke' | 'setNotice'>; unready: string;
}) {
  const invoke = (tool: string, input: unknown) => invokeInEditor(session, { moduleId }, { tool, input, unready });
  return {
    /** The new Library item, once the Library has it. */
    save: async () => filed.safeParse(await invoke(documents.saveTool, { id: crypto.randomUUID() })).data?.resultAssetIds[0],
    reopen: async (assetId: string) => await invoke(documents.openTool, { assetId }) !== undefined,
  };
}

/** The calls behind the Library menu, one at a time, with a notice when each succeeds. */
export function useDocumentActions(moduleId: string, documents: EditorDocuments | undefined, session: Session) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const once = async (work: () => Promise<boolean>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      return await work();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const use = async (tool: string | undefined, input: unknown, done: string) => {
    if (!tool) return false;
    const result = await invokeInEditor(session, { moduleId }, { tool, input, unready: t(unreadyEditor) });
    if (result === undefined) return false;
    const said = remarks.safeParse(result).data?.notices ?? [];
    session.setSuccess([done, ...said].map(text => t(text)).join(' '));
    return true;
  };
  const run = (tool: string | undefined, input: unknown, done: string) => once(() => use(tool, input, done));
  const create = () => once(async () => {
    const assetId = documents?.create && await createInLibrary(session, documents.create);
    return !!assetId && use(documents.openTool, { assetId }, 'Created in the Library and opened.');
  });
  return {
    busy, create,
    open: (assetId: string) => run(documents?.openTool, { assetId }, 'Opened from the Library.'),
    save: () => run(documents?.saveTool, { id: crypto.randomUUID() }, 'Saved to the Library as a new item.'),
    exported: (file: EditorDocument) => { void keepExport(session, { file, t }); },
  };
}

/** An editor page has no model of its own to say where the owner is, so its frame does. */
export function useEditorPageContext({ api, route }: { api: StudioApi; route: ModulePath }) {
  usePageContext({ api, route, selected: [], visible: [] });
}
