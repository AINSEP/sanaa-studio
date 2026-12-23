import { useEffect } from 'react';

export function dockWantsEscape({ key, defaultPrevented, claimed }: { key: string; defaultPrevented: boolean; claimed: boolean }) {
  return key === 'Escape' && !defaultPrevented && !claimed;
}

function overlayOpen() {
  const selector = 'dialog[open], [role="dialog"], [role="menu"], [role="listbox"], [aria-haspopup][aria-expanded="true"], .jini-conv-rename';
  return Array.from(document.querySelectorAll(selector)).some(element => element.getClientRects().length > 0);
}
export function useDockEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    let claimed = false;
    // Snapshot before a menu's key handler removes it. Close only in the bubble phase.
    const capture = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') claimed = event.repeat || overlayOpen(); };
    const bubble = (event: globalThis.KeyboardEvent) => {
      if (dockWantsEscape({ key: event.key, defaultPrevented: event.defaultPrevented, claimed })) {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', capture, true);
    window.addEventListener('keydown', bubble);
    return () => { window.removeEventListener('keydown', capture, true); window.removeEventListener('keydown', bubble); };
  }, [open, close]);
}
