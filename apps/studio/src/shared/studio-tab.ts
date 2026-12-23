const key = 'sanaa.tab.inUse';
let own: string | undefined;

function lastUsed() {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

/**
 * Whether this is the Studio tab in use: the focused one, or, while the person works in another app, the last one that
 * was focused. An agent in a terminal can move that tab, and must then read the page it shows.
 */
export function isStudioTabInUse(tab: Pick<Document, 'visibilityState' | 'hasFocus'> | undefined = globalThis.document) {
  if (!tab) return true;
  if (tab.visibilityState !== 'visible') return false;
  own ??= crypto.randomUUID();
  if (!tab.hasFocus()) return [null, own].includes(lastUsed());
  try { localStorage.setItem(key, own); }
  catch { /* Without storage every visible tab counts as in use. */ }
  return true;
}

/** A closed tab must not keep the others from reporting. */
export function releaseStudioTab() {
  if (!own || lastUsed() !== own) return;
  try { localStorage.removeItem(key); }
  catch { /* Nothing was recorded. */ }
}
