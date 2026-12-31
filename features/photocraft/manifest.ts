import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * PhotoCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const photocraftPage = {
  moduleId: 'photocraft',
  version: '0.24.6',
  entry: 'index.html',
  // 0.24.6 loads `app/photocraft-web.js`, which imports `snippets/` relative to `app/`; the zip has it one level up.
  aliases: [{ from: 'app/snippets/', to: 'snippets/' }],
  // The greys of its Medium Light theme, the one Studio puts it in: its menus, bars and panels are all `surface`.
  light: { surface: '#b8b8b8', field: '#c6c6c6' },
  panel: { width: 290, top: 68 },
  colors: { surface: '#282828', field: '#202020' },
  // Help, the last of its menus, ends at 484px in 0.24.5.
  menuRow: { place: 'over', height: 32, end: 500, color: '#323232' },
} satisfies CraftEditorPage;

/** Plain JSON: what PhotoCraft adds to Studio. Strings are keys in Studio's `en.json`. */
export const photocraftManifest = {
  id: 'photocraft',
  label: 'PhotoCraft',
  description: 'Adjust, crop, resize and export Library images. Every edit saves a new image and keeps the original.',
  version: '0.1.0',
  toolNamespace: 'photo',
  routes: [{
    path: '/modules/photocraft/editor', kind: 'workspace', label: 'PhotoCraft', editor: photocraftPage,
    sidebar: { group: 'modules', order: 10, icon: 'image-edit-line' },
  }],
  slots: [{ slotId: 'canvas.inspector', id: 'photocraft.adjust', order: 40, viewKey: 'photocraft.adjust', label: 'Adjust' }],
  tools: [
    'photo.list_commands', 'photo.describe_command', 'photo.inspect', 'photo.job.get', 'photo.job.cancel',
    'photo.adjust', 'photo.crop', 'photo.resize', 'photo.export', 'photo.run_command',
    'photo.document.look', 'photo.document.open', 'photo.document.edit', 'photo.document.revert', 'photo.document.save', 'photo.document.answer',
  ],
} satisfies ModuleDefinition['manifest'];
