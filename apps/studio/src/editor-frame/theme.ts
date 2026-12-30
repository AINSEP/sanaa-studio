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

/** Studio's accent colour, when it is written as #rrggbb, the one form every editor's colour setting takes. */
function wornAccent() {
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--highlight').trim();
  return /^#[0-9a-f]{6}$/i.test(accent) ? accent : undefined;
}

/** A theme or accent change shows as one of these; `themes/appearance-runtime.ts` writes them. */
function watchAccent(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ['data-color-scheme', 'data-theme', 'style'] });
  return () => observer.disconnect();
}

type Look = { scheme: ColorScheme; accent?: string };

/** Asks one loaded editor to wear `scheme` and `accent`, now or when the tab next shows. Returns how to stop waiting. */
export function dressEditor(editor: EditorDocumentPort, { scheme, accent }: Look, page: Page = document) {
  const apply = () => {
    if (page.visibilityState !== 'visible') return;
    stop();
    // An editor that does not answer keeps the theme it has; nothing of the owner's work depends on it.
    void editor.theme?.(scheme, accent).catch(() => undefined);
  };
  const stop = () => page.removeEventListener('visibilitychange', apply);
  page.addEventListener('visibilitychange', apply);
  apply();
  return stop;
}

/**
 * Turns a loaded editor light or dark with Studio, with Studio's accent where the editor has a setting for it: once
 * when its page is ready, then each time either changes. What the owner picks inside the editor stays until then. An
 * editor reads keys only while the tab shows, so a hidden tab waits for that.
 */
export function useEditorTheme(editor: EditorDocumentPort | undefined) {
  const scheme = useStudioScheme();
  const accent = useSyncExternalStore(watchAccent, wornAccent, () => undefined);
  useEffect(() => editor && dressEditor(editor, { scheme, accent }), [editor, scheme, accent]);
}

export function useStudioScheme() {
  return useSyncExternalStore(watchWorn, worn, (): ColorScheme => 'dark');
}
