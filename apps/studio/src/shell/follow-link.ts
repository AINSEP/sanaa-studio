import type { MouseEvent } from 'react';

/** A plain click stays in Studio; a modified one is left to the browser, which opens a tab or window. */
export function followLink(event: MouseEvent<HTMLAnchorElement>, open: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  open();
}
