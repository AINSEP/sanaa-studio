import { parseJsonOrUndef } from '@jini-ai/core/contracts/storage';
import { isAccent } from '@jini-ai/theming';
import { customKey, unpackLocalTheme } from './custom-package.js';
import { fontChoices, type FontId } from './fonts.js';

export const themeIds = ['ember', 'paper', 'graphite'] as const;
export const schemePreferences = ['light', 'dark', 'system'] as const;
export type ThemeId = typeof themeIds[number] | 'custom';
export type SchemePreference = typeof schemePreferences[number];
export type AppearancePreference = { theme: ThemeId; scheme: SchemePreference; accent: string | null; font: FontId };
export const appearanceKey = 'sanaa.appearance';

type StoredAppearance = Partial<Record<keyof AppearancePreference, unknown>>;
function parseStored(raw?: string | null): StoredAppearance {
  const value = parseJsonOrUndef({ s: raw });
  return value && typeof value === 'object' ? value : {};
}

function preferredTheme(value: unknown, hasCustom: boolean): ThemeId {
  if (value === 'custom' && hasCustom) return 'custom';
  return themeIds.find(theme => theme === value) ?? 'ember';
}

export function parseAppearance(raw?: string | null, hasCustom = false): AppearancePreference {
  const stored = parseStored(raw);
  const theme = preferredTheme(stored.theme, hasCustom);
  const scheme = schemePreferences.find(value => value === stored.scheme) ?? (theme === 'paper' ? 'light' : 'dark');
  return { theme, scheme, accent: isAccent(stored.accent) ? stored.accent.toLowerCase() : null,
    font: fontChoices.find(value => value.id === stored.font)?.id ?? 'theme' };
}

export function resolvedScheme(scheme: SchemePreference, systemDark: boolean) {
  return scheme === 'system' ? (systemDark ? 'dark' : 'light') : scheme;
}

export function readAppearance(read = (key: string) => localStorage.getItem(key)) {
  try {
    const custom = unpackLocalTheme(read(customKey));
    return { preference: parseAppearance(read(appearanceKey), !!custom), custom };
  } catch { return { preference: parseAppearance(), custom: undefined }; }
}

export const systemSchemeQuery = '(prefers-color-scheme: dark)';
