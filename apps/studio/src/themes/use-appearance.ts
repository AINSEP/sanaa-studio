import { useLayoutEffect, useState } from 'react';
import { applyAppearance } from './appearance-runtime.js';
import { customKey, packLocalTheme } from './custom-package.js';
import { importThemeFolder } from './theme-folder.js';
import { appearanceKey, readAppearance, resolvedScheme, systemSchemeQuery, type AppearancePreference } from './preference.js';

export function useAppearance() {
  const [state, updateState] = useState(readAppearance);
  const { preference, custom } = state;
  const [media] = useState(() => matchMedia(systemSchemeQuery));
  const [systemDark, setSystemDark] = useState(() => media.matches);
  useLayoutEffect(() => {
    const sync = () => setSystemDark(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [media]);
  useLayoutEffect(() => applyAppearance(preference, systemDark, custom), [preference, systemDark, custom]);

  function change(changes: Partial<AppearancePreference>) {
    const next = { ...preference, ...changes };
    updateState({ preference: next, custom });
    savePreference(next);
  }
  async function install(files: readonly File[]) {
    const nextPackage = await importThemeFolder(files);
    try { localStorage.setItem(customKey, JSON.stringify(packLocalTheme(nextPackage))); }
    catch { throw new Error('This browser could not save the design system. Free some local storage and try again.'); }
    const next = { ...preference, theme: 'custom' as const };
    updateState({ custom: nextPackage, preference: next });
    savePreference(next);
  }
  const remove = () => {
    localStorage.removeItem(customKey);
    const next = preference.theme === 'custom' ? { ...preference, theme: 'ember' as const } : preference;
    updateState({ preference: next, custom: undefined });
    savePreference(next);
  };
  return { ...state, scheme: resolvedScheme(preference.scheme, systemDark), change, install, remove };
}

function savePreference(preference: AppearancePreference) {
  try { localStorage.setItem(appearanceKey, JSON.stringify(preference)); } catch { /* A session can still use it. */ }
}
