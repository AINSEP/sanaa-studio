/**
 * An AI edit reaches the editor as a freshly opened file, so the editor itself no longer counts it, or the owner's hand
 * work under it, as unsaved. Studio's page warns instead, with the browser's own prompt, until the Library has it.
 */
export function createUnsavedGuard(page: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>) {
  const unsaved = new Set<string>();
  /** Documents edited in place, by the name their editor gives them, or '' when it does not say which one it was. */
  const edited = new Set<string>();
  const warn = (event: Event) => { event.preventDefault(); };
  const update = () => {
    if (unsaved.size + edited.size) page.addEventListener('beforeunload', warn);
    else page.removeEventListener('beforeunload', warn);
  };
  return {
    /** What is unsaved, by file name. An edit in place has no file name to show, so all of them are one ''. */
    names: () => [...unsaved, ...edited.size ? [''] : []],
    changed: (name: string) => { unsaved.add(name); update(); },
    saved: (name: string) => { unsaved.delete(name); update(); },
    edited: (document = '') => { edited.add(document); update(); },
    isEdited: () => edited.size > 0,
    /** The Library has the edits in this document, or in every one. */
    kept: (document?: string) => {
      if (document === undefined) edited.clear();
      else edited.delete(document);
      update();
    },
    clear: () => { unsaved.clear(); edited.clear(); update(); },
  };
}
export type UnsavedGuard = ReturnType<typeof createUnsavedGuard>;
