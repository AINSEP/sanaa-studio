import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { studioSettings, type ColorScheme, type EditorDocumentPort } from '@sanaa/contracts';
import type { EditorDocuments } from '../module-views.js';
import type { Session } from '../shared/hooks.js';
import { reloadCalls, unreadyEditor } from './hooks.js';
import { reloadEditor, type ReloadBlock, type ReloadSteps } from './reload-rules.js';
import { forgetStartedScheme, settingsBlock } from './startup-theme.js';
import { useStudioScheme, worn } from './theme.js';

/** How long a reloaded editor has to be ready before Studio gives up on reopening the project in it. */
const readyMs = 150_000;

/**
 * One editor frame's life across reloads. `generation` is undefined while the old frame is being taken down; the frame
 * made for the next number starts in Studio's mode. `ready` is told each page's document port.
 */
export function useEditorGeneration(moduleId: string) {
  const [generation, setGeneration] = useState<number | undefined>(0);
  const [port, setPort] = useState<EditorDocumentPort>();
  const count = useRef(0);
  const waiting = useRef<() => void>(undefined);
  const ready = useRef((next: EditorDocumentPort | undefined) => {
    setPort(next);
    if (next) waiting.current?.();
  }).current;
  /** Resolves once the new page's editor is ready, or after `readyMs`. */
  const reload = async () => {
    setGeneration(undefined);
    await forgetStartedScheme(moduleId);
    const loaded = new Promise<void>(resolve => {
      const timer = setTimeout(resolve, readyMs);
      waiting.current = () => { clearTimeout(timer); resolve(); };
    });
    count.current += 1;
    setGeneration(count.current);
    await loaded;
    waiting.current = undefined;
  };
  return { generation, port, ready, reload };
}

/** Whether anything was done in the frame's current page: by the owner's own input, or through Studio. */
export function useTouched(frame: HTMLIFrameElement | null) {
  const touched = useRef(false);
  useEffect(() => {
    if (!frame) return;
    touched.current = false;
    let child: Window | null = null;
    const heard = (event: Event) => { if (event.isTrusted) touched.current = true; };
    const types = ['pointerdown', 'keydown', 'drop', 'paste'] as const;
    const attach = () => {
      // The browser's own error page is another origin, which refuses this.
      try {
        child = frame.contentWindow;
        for (const type of types) child?.addEventListener(type, heard, true);
      } catch { touched.current = true; }
    };
    attach();
    frame.addEventListener('load', attach);
    return () => {
      frame.removeEventListener('load', attach);
      try { for (const type of types) child?.removeEventListener(type, heard, true); }
      catch { /* The frame has left this origin. */ }
    };
  }, [frame]);
  return { touched: () => touched.current, touch: () => { touched.current = true; } };
}

const watchShown = (changed: () => void) => {
  document.addEventListener('visibilitychange', changed);
  return () => document.removeEventListener('visibilitychange', changed);
};
const useTabShown = () => useSyncExternalStore(watchShown, () => document.visibilityState === 'visible', () => false);

export type ThemeReload = {
  moduleId: string; session: Session; documents: EditorDocuments | undefined; active: boolean;
  /** The mode the editor's own settings say it is in. */
  editorScheme: ColorScheme | undefined;
  editor: ReturnType<typeof useEditorGeneration>;
  touched(): boolean;
};

/**
 * Reloading an open editor to wear Studio's mode: by the owner's button, or by itself after Studio's theme changed when
 * the owner turned that on. Editors are reloaded only while they show, as only then do they answer.
 */
export function useThemeReload(input: ThemeReload) {
  const t = useT();
  const { session, active, editorScheme, editor } = input;
  const scheme = useStudioScheme();
  const shown = useTabShown() && active;
  const [busy, setBusy] = useState(false);
  /** Why the last try left the editor alone, and in which of Studio's modes it was. */
  const [left, setLeft] = useState<{ block: ReloadBlock; scheme: ColorScheme }>();
  const running = useRef(false);
  const reloadable = !!editor.port?.release;
  const mismatched = editorScheme !== undefined && editorScheme !== scheme;

  const run = async () => {
    if (running.current || !editor.port) return;
    running.current = true;
    setBusy(true);
    setLeft(undefined);
    try {
      const outcome = await reloadEditor(stepsFor({ ...input, unready: t(unreadyEditor) }, editor.port));
      if (!outcome.reloaded) setLeft({ block: outcome.block, scheme: worn() });
      else if (outcome.unopened) session.setNotice(t('The editor reloaded but did not reopen the project. It is saved in your Library.'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  /** Runs only when the owner asked for reloads without the button. */
  const automatic = useRef(async () => undefined as void);
  automatic.current = async () => {
    const result = await session.api.invoke('studio.settings.get', {}).catch(() => undefined);
    if (studioSettings.safeParse(result?.ok ? result.value : undefined).data?.reloadEditorsOnTheme) await run();
  };

  // The mode this editor was last brought up to date with: one try for each change of Studio's theme.
  const settled = useRef(scheme);
  useEffect(() => {
    if (!shown || !reloadable || settled.current === scheme) return;
    settled.current = scheme;
    if (mismatched) void automatic.current();
  }, [scheme, shown, reloadable, mismatched]);

  return { offered: busy || (reloadable && mismatched), busy, block: left?.scheme === scheme ? left.block : undefined, run };
}

function stepsFor({ moduleId, session, documents, editor, touched, unready }: ThemeReload & { unready: string }, port: EditorDocumentPort): ReloadSteps {
  return {
    ...reloadCalls({ moduleId, documents: documents!, session, unready }),
    settingsBlock: () => settingsBlock(moduleId),
    untouched: () => !touched(),
    release: () => port.release!(),
    reload: editor.reload,
  };
}

/** Why an editor was left as it was, in the owner's words. */
function useReason(block: ReloadBlock | undefined) {
  const t = useT();
  if (!block) return undefined;
  return {
    'other-tab': t('This editor is also open in another Studio tab. Close it there, then try again.'),
    'no-settings': t('This browser does not let Studio change the editor’s settings, so a reload would keep the same mode.'),
    'save-failed': t('The project was not saved. Close any dialog in the editor. A project that was never saved, or an editor with nothing open, cannot be reloaded this way.'),
    'no-answer': t('The editor did not answer. Close any dialog in it, then try again.'),
    unconfirmed: t('The project changed while it was being saved. Try again.'),
    unsaved: t('The editor still has unsaved work. Try again.'),
    'other-documents': t('Another document is open in the editor and may not be saved. Save it and close it there, then try again.'),
    unchecked: t('Studio could not check the other open documents.'),
  }[block];
}

export function ReloadNotice({ model }: { model: ReturnType<typeof useThemeReload> }) {
  const t = useT();
  const reason = useReason(model.block);
  if (!model.offered) return null;
  return <div className="studio-editor-reload">
    <Button variant="secondary" agentHandle="editor-reload-theme" disabled={model.busy} onPress={() => { void model.run(); }}>
      {t(model.busy ? 'Reloading…' : 'Reload to match theme')}
    </Button>
    <span>{t('Saves a copy to the Library first. Reloading clears the editor’s undo history.')}</span>
    {reason && <p role="alert">{t('Not reloaded.')} {reason}</p>}
  </div>;
}
