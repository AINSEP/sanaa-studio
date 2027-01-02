import { useLayoutEffect, useRef, useState } from 'react';
import { applyAppearance } from './appearance-runtime.js';
import { customKey, packLocalTheme } from './custom-package.js';
import { importThemeFolder } from './theme-folder.js';
import { appearanceKey, readAppearance, resolvedScheme, systemSchemeQuery, type AppearancePreference } from './preference.js';

type AppearanceState = ReturnType<typeof readAppearance>;

export function useAppearance() {
  const [state, updateState] = useState(readAppearance);
  const latest = useRef(state);
  const installGeneration = useRef(0);
  const { preference, custom } = state;
  const [media] = useState(() => matchMedia(systemSchemeQuery));
  const [systemDark, setSystemDark] = useState(() => media.matches);
  useLayoutEffect(() => {
    const sync = () => setSystemDark(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [media]);
  useLayoutEffect(() => applyAppearance(preference, systemDark, custom), [preference, systemDark, custom]);

  function commit(next: AppearanceState) {
    latest.current = next;
    updateState(next);
    savePreference(next.preference);
  }
  function change(changes: Partial<AppearancePreference>) {
    const current = latest.current;
    commit({ preference: { ...current.preference, ...changes }, custom: current.custom });
  }
  /** False when a later install or removal overtook this one, which then changed nothing. */
  async function install(files: readonly File[]) {
    const generation = ++installGeneration.current;
    const nextPackage = await importThemeFolder(files);
    if (generation !== installGeneration.current) return false;
    try { localStorage.setItem(customKey, JSON.stringify(packLocalTheme(nextPackage))); }
    catch { throw new Error('This browser could not save the design system. Free some local storage and try again.'); }
    commit({ preference: { ...latest.current.preference, theme: 'custom' as const }, custom: nextPackage });
    return true;
  }
  const remove = () => {
    installGeneration.current += 1;
    try { localStorage.removeItem(customKey); } catch { /* Blocked storage must not leave the removed theme on screen. */ }
    const current = latest.current;
    const next = current.preference.theme === 'custom' ? { ...current.preference, theme: 'ember' as const } : current.preference;
    commit({ preference: next, custom: undefined });
  };
  return { ...state, scheme: resolvedScheme(preference.scheme, systemDark), change, install, remove };
}

function savePreference(preference: AppearancePreference) {
  try { localStorage.setItem(appearanceKey, JSON.stringify(preference)); } catch { /* A session can still use it. */ }
}
