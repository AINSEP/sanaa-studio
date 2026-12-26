import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * SoundCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const soundcraftPage = {
  moduleId: 'soundcraft',
  version: '0.21.0',
  entry: 'index.html',
  // No demo session.
  query: 'empty',
  aliases: [],
  light: { surface: '#ccced2', field: '#ecedef' },
  // Its right-hand column, the clip list, is narrower than the chat, so the chat sits beside the editor.
  panel: { width: 340, top: 0, place: 'beside' },
  colors: { surface: '#252525', field: '#1c1c1c' },
  // Fit the full transport toolbar beside Studio’s chat at the standard desktop viewport.
  zoom: 0.7,
  // The toolbar shows all of its transport buttons from this width. In a narrower window the editor shrinks to keep it.
  fit: { width: 1266, minZoom: 0.6 },
} satisfies CraftEditorPage;

/** Module metadata. The label and description are English dictionary keys. */
export const soundcraftManifest = {
  id: 'soundcraft',
  label: 'SoundCraft',
  description: 'Inspect, trim, mix and export Library audio.',
  version: '0.1.0',
  toolNamespace: 'sound',
  routes: [{
    path: '/modules/soundcraft/editor', kind: 'workspace', label: 'SoundCraft', editor: soundcraftPage,
    sidebar: { group: 'modules', order: 40, icon: 'music-line' },
  }, {
    path: '/modules/soundcraft/edit', kind: 'workspace', label: 'Audio tools', viewKey: 'soundcraft.edit',
    sidebar: { group: 'modules', order: 41, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['sound.inspect', 'sound.trim', 'sound.mix', 'sound.export', 'sound.run_command', 'sound.job.get', 'sound.job.cancel',
    'sound.list_commands', 'sound.describe_command',
    'sound.document.open', 'sound.document.look', 'sound.document.edit', 'sound.document.revert', 'sound.document.save'],
} satisfies ModuleDefinition['manifest'];
