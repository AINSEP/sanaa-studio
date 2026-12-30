import { useState, useSyncExternalStore } from 'react';
import { readPreference } from '../shared/preferences.js';

export type Side = 'ai' | 'controls';
/** `side` is what ordinary pages last showed; editors keep their own, so they open on the chat whatever another page showed. */
export type Column = { side: Side; editorSide: Side; open: boolean };
/** Below this width the right-hand column folds away and opens over the page. */
export const narrowQuery = '(max-width: 1023px)';

export const sideKey = (editor: boolean) => editor ? 'editorSide' as const : 'side' as const;
const savedSide = (editor: boolean): Side => readPreference('column.' + sideKey(editor), 'ai') === 'controls' ? 'controls' : 'ai';
export const initialColumn = (): Column => ({ side: savedSide(false), editorSide: savedSide(true), open: false });
/** A page without controls shows the chat; the saved choice waits for one that has them. */
export const effectiveSide = (side: Side, hasControls: boolean): Side => hasControls ? side : 'ai';

type ShownColumn = { side: Side; open: boolean; narrow: boolean; beside?: boolean };

/** The side whose button is filled, if its column is on screen. Beside an editor, Controls puts no column there. */
export function activeSide({ side, open, narrow, beside }: ShownColumn) {
  if (beside && side === 'controls') return undefined;
  return !narrow || open ? side : undefined;
}

type RightColumn = { side: Side; saved: Side; open: boolean; hasControls: boolean; noControls: boolean };
type ColumnPage = { page?: string; editor: boolean };

function waitsForControls({ saved, hasControls, noControls }: RightColumn, { page, editor }: ColumnPage) {
  if (!page) return true;
  if (saved === 'ai' || hasControls) return false;
  return editor || (!noControls && (page === '/library' || page === '/canvas'));
}

export function useAssistantReveal(column: RightColumn, { narrow, ...page }: ColumnPage & { narrow: boolean }) {
  const requested = column.open && column.saved === 'ai';
  const shown = activeSide({ ...column, narrow }) === 'ai' && (requested || !waitsForControls(column, page));
  const [opened, setOpened] = useState(shown);
  // Keep the dock mounted after its first reveal so hiding it preserves the current turn.
  if (shown && !opened) setOpened(true);
  return { shown, opened };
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
