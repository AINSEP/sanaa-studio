import type { EditorStartupTheme } from '@sanaa/contracts';

// UiState's required fields in 0.7.4. The remaining fields have defaults in the editor.
const initial = JSON.stringify({
  mode: 'Painting', layout: 'Split', hide_ui: false,
  windows: { export: false, new_project: false, about: false, shortcuts: false },
  uv_zoom: 1, uv_pan: [0, 0], layer_channel: 'BaseColor', shelf_filter: '',
  new_project: { resolution: 1024 },
});
const path = ['prefs', 'brightness'];

export function createStartupTheme(edit: (text: string, path: string[], scheme: string) => string): EditorStartupTheme {
  return {
    key: 'ui.json',
    legacyKey: 'ui',
    read(raw) {
      const value = JSON.parse(raw ?? '{}')?.prefs?.brightness;
      return value === 'light' || value === 'mediumLight' ? 'light' : 'dark';
    },
    update(raw, scheme) {
      const text = raw ?? initial;
      const settings = JSON.parse(text);
      if (!settings || Array.isArray(settings) || typeof settings !== 'object') return;
      const prefs = settings.prefs;
      if (prefs !== undefined && (!prefs || Array.isArray(prefs) || typeof prefs !== 'object')) return;
      return edit(text, path, scheme === 'light' ? 'light' : 'mediumDark');
    },
  };
}
