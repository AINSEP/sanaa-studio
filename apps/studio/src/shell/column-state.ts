import { useSyncExternalStore } from 'react';
import { readPreference } from '../shared/preferences.js';

export type Side = 'ai' | 'controls';
/** `side` is what ordinary pages last showed; editors keep their own, so they open on the chat whatever another page showed. */
export type Column = { side: Side; editorSide: Side; open: boolean };
/** Below this width the right-hand column folds away and opens over the page. */
export const narrowQuery = '(max-width: 859px)';

export const sideKey = (editor: boolean) => editor ? 'editorSide' as const : 'side' as const;
const savedSide = (editor: boolean): Side => readPreference('column.' + sideKey(editor), 'ai') === 'controls' ? 'controls' : 'ai';
export const initialColumn = (): Column => ({ side: savedSide(false), editorSide: savedSide(true), open: false });
/** A page without controls shows the chat; the saved choice waits for one that has them. */
export const effectiveSide = (side: Side, hasControls: boolean): Side => hasControls ? side : 'ai';

/** The side whose button is filled, if the column is on screen at all. */
export function activeSide({ side, open, narrow }: { side: Side; open: boolean; narrow: boolean }) {
  return !narrow || open ? side : undefined;
}

export function useNarrow() {
  return useSyncExternalStore(change => {
    const media = window.matchMedia(narrowQuery);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, () => window.matchMedia(narrowQuery).matches, () => false);
}

/** Focus an element once it is on screen and usable; the chat loads after the page does. */
export function focusWhenReady(selector: string, patience = 15_000) {
  const attempt = () => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element?.getClientRects().length) return false;
    element.focus();
    return true;
  };
  if (attempt()) return () => undefined;
  const observer = new MutationObserver(() => { if (attempt()) stop(); });
  const timer = setTimeout(() => stop(), patience);
  const stop = () => { observer.disconnect(); clearTimeout(timer); };
  observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  return stop;
}
