import { useEffect } from 'react';

type Escape = Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target' | 'preventDefault'>;
const selector = 'details.workspace-disclosure[open], details.canvas-new[open]';

/** Escape closes one open popover form and claims the key, so the chat dock stays open. */
export function closeDisclosure(event: Escape, root: Pick<Document, 'querySelectorAll'>) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  // Pages stay mounted while hidden; only a popover on screen may take the key.
  const open = Array.from(root.querySelectorAll<HTMLDetailsElement>(selector)).filter(element => element.getClientRects().length > 0);
  const target = event.target as Node | null;
  const details = open.find(element => element.contains(target)) ?? open.at(-1);
  if (!details) return;
  event.preventDefault();
  details.open = false;
  details.querySelector('summary')?.focus();
}

export function useDisclosureEscape() {
  useEffect(() => {
    // The document hears the key before the window, where the chat dock listens.
    const listen = (event: KeyboardEvent) => closeDisclosure(event, document);
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);
}
