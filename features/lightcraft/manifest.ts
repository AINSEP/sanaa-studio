import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * LightCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const lightcraftPage = {
  moduleId: 'lightcraft',
  version: '0.23.0',
  entry: 'index.html',
  // LightCraft's embedding mode: it imports posted pictures and hands exports to the page that frames it.
  query: 'host=parent',
  aliases: [],
  light: { surface: '#e6e6e6', field: '#f6f6f6' },
  // The chat covers its right-hand column, the edit panel and its switcher, from below the top bar.
  panel: { width: 318, top: 42 },
  colors: { surface: '#2d2d2d', field: '#222222' },
} satisfies CraftEditorPage;

/** LightCraft's module catalog entry. Studio translates the label and description through en.json. */
export const lightcraftManifest = {
  id: 'lightcraft',
  label: 'LightCraft',
  description: 'Develop and export Library photos with LightCraft.',
  version: '0.1.0',
  toolNamespace: 'light',
  routes: [{
    path: '/modules/lightcraft/editor', kind: 'workspace', label: 'LightCraft', editor: lightcraftPage,
    sidebar: { group: 'modules', order: 20, icon: 'image-line' },
  }, {
    path: '/modules/lightcraft/develop', kind: 'workspace', label: 'Develop photos', viewKey: 'lightcraft.page',
    sidebar: { group: 'modules', order: 21, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['light.inspect', 'light.apply', 'light.export', 'light.run_command', 'light.list_commands', 'light.describe_command', 'light.job.get', 'light.job.cancel',
    'light.document.open', 'light.document.look', 'light.document.edit', 'light.document.revert', 'light.document.save'],
} satisfies ModuleDefinition['manifest'];
