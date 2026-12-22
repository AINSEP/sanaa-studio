import { useSyncExternalStore } from 'react';
import type { LibraryMenu } from '../shell/menus.js';

/** Each frame knows its own files and calls; the shell reads them from outside the frame. */
const menus = new Map<string, LibraryMenu>();
const listeners = new Set<() => void>();
const changed = () => { for (const listener of listeners) listener(); };

export function publishLibrary(moduleId: string, menu: LibraryMenu) {
  menus.set(moduleId, menu);
  changed();
  return () => {
    if (menus.get(moduleId) !== menu) return;
    menus.delete(moduleId);
    changed();
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useLibraryMenu(moduleId: string | undefined) {
  const read = () => moduleId === undefined ? undefined : menus.get(moduleId);
  return useSyncExternalStore(subscribe, read, read);
}
