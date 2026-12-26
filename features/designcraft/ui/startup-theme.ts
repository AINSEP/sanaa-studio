import type { EditorStartupTheme } from '@sanaa/contracts';

export function createStartupTheme(edit: (text: string, path: string[], scheme: string) => string): EditorStartupTheme {
  return {
    key: 'designcraft.theme',
    read(raw) {
      const settings = JSON.parse(raw ?? '{}');
      const mode = settings?.appTheme?.mode ?? settings?.appearanceMode;
      if (mode === 'system') return;
      return mode === 'light' ? 'light' : 'dark';
    },
    update(raw, scheme) {
      const text = raw ?? '{}';
      const settings = JSON.parse(text);
      if (!settings || Array.isArray(settings) || typeof settings !== 'object') return;
      const own = settings.appTheme;
      if (own != null && (Array.isArray(own) || typeof own !== 'object')) return;
      const path = own?.mode !== undefined ? ['appTheme', 'mode'] : ['appearanceMode'];
      return edit(text, path, scheme);
    },
  };
}
