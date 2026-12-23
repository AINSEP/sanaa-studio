import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * EffectCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const effectcraftPage = {
  moduleId: 'effectcraft',
  version: '0.27.0',
  entry: 'index.html',
  // No demo project, and no service worker: Studio serves the files itself, so a second copy in the browser only
  // takes room and would outlive an uninstall.
  query: 'empty&nosw',
  aliases: [],
  light: { surface: '#e6e6e6', field: '#fafafa' },
  // Preview, Properties and Align make a column of fixed width below the menu and toolbar.
  panel: { width: 305, top: 66 },
  colors: { surface: '#232323', field: '#171717' },
} satisfies CraftEditorPage;

export const effectcraftManifest = {
  id: 'effectcraft',
  label: 'EffectCraft',
  description: 'Apply visual effects to Library videos and export the results.',
  version: '0.1.0',
  toolNamespace: 'effect',
  routes: [{
    path: '/modules/effectcraft/editor', kind: 'workspace', label: 'EffectCraft', editor: effectcraftPage,
    sidebar: { group: 'modules', order: 20, icon: 'film-line' },
  }, {
    path: '/modules/effectcraft/overview', kind: 'workspace', label: 'Effect tools', viewKey: 'effectcraft.page',
    sidebar: { group: 'modules', order: 21, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['effect.list', 'effect.apply', 'effect.export', 'effect.run_command', 'effect.list_commands', 'effect.describe_command', 'effect.job.get', 'effect.job.cancel',
    'effect.document.open', 'effect.document.look', 'effect.document.edit', 'effect.document.revert', 'effect.document.save'],
} satisfies ModuleDefinition['manifest'];
