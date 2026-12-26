/**
 * An AI edit reaches the editor as a freshly opened file, so the editor itself no longer counts it, or the owner's hand
 * work under it, as unsaved. Studio's page warns instead, with the browser's own prompt, until the Library has it.
 */
export function createUnsavedGuard(page: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>) {
  const unsaved = new Set<string>();
  const warn = (event: Event) => { event.preventDefault(); };
  const update = () => {
    if (unsaved.size) page.addEventListener('beforeunload', warn);
    else page.removeEventListener('beforeunload', warn);
  };
  return {
    names: () => [...unsaved],
    changed: (name: string) => { unsaved.add(name); update(); },
    saved: (name: string) => { unsaved.delete(name); update(); },
    clear: () => { unsaved.clear(); update(); },
  };
}
export type UnsavedGuard = ReturnType<typeof createUnsavedGuard>;
