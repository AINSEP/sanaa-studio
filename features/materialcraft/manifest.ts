import type { CraftEditorPage, ModuleManifest } from '@sanaa/contracts';

/**
 * MaterialCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const materialcraftPage = {
  moduleId: 'materialcraft',
  version: '0.5.0',
  entry: 'index.html',
  aliases: [],
  // Its right-hand column shrinks with the window (about 170 px at 1024 wide), so the chat sits beside the editor.
  panel: { width: 340, top: 0, place: 'beside' },
  light: { surface: '#f0f0f0', field: '#ffffff' },
  colors: { surface: '#535353', field: '#454545', dim: '#c8c8c8' },
} satisfies CraftEditorPage;

/** Labels are keys in Studio's English dictionary. */
export const materialcraftManifest = {
  id: 'materialcraft',
  label: 'MaterialCraft',
  description: 'Inspect, create and export procedural materials.',
  version: '0.1.0',
  toolNamespace: 'material',
  routes: [{
    path: '/modules/materialcraft/editor', kind: 'workspace', label: 'MaterialCraft', editor: materialcraftPage,
    sidebar: { group: 'modules', order: 30, icon: 'stack-line' },
  }, {
    path: '/modules/materialcraft/workspace', kind: 'workspace', label: 'Material tools', viewKey: 'materialcraft.page',
    sidebar: { group: 'modules', order: 31, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['material.inspect', 'material.generate', 'material.export', 'material.run_command', 'material.list_commands', 'material.job.get', 'material.job.cancel', 'material.describe_command',
    'material.document.open', 'material.document.look', 'material.document.edit', 'material.document.revert', 'material.document.save'],
} satisfies ModuleManifest;
