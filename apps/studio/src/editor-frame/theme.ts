import { useEffect, useSyncExternalStore } from 'react';
import type { ColorScheme, EditorDocumentPort } from '@sanaa/contracts';

/** What the page wears now; `themes/appearance-runtime.ts` writes it, also when the system's own setting changes. */
export const worn = (): ColorScheme => document.documentElement.dataset.colorScheme === 'light' ? 'light' : 'dark';

export function watchWorn(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ['data-color-scheme'] });
  return () => observer.disconnect();
}

type Page = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;

/** Asks one loaded editor to wear `scheme`, now or when the tab next shows. Returns how to stop waiting. */
export function dressEditor(editor: EditorDocumentPort, scheme: ColorScheme, page: Page = document) {
  const apply = () => {
    if (page.visibilityState !== 'visible') return;
    stop();
    // An editor that does not answer keeps the theme it has; nothing of the owner's work depends on it.
    void editor.theme?.(scheme).catch(() => undefined);
  };
  const stop = () => page.removeEventListener('visibilitychange', apply);
  page.addEventListener('visibilitychange', apply);
  apply();
  return stop;
}

/**
 * Turns a loaded editor light or dark with Studio: once when its page is ready, then each time Studio's theme changes.
 * A theme the owner picks inside the editor stays until then. An editor reads keys only while the tab shows, so a
 * hidden tab waits for that.
 */
export function useEditorTheme(editor: EditorDocumentPort | undefined) {
  const scheme = useStudioScheme();
  useEffect(() => editor && dressEditor(editor, scheme), [editor, scheme]);
}


export function useStudioScheme() {
  return useSyncExternalStore(watchWorn, worn, (): ColorScheme => 'dark');
}
