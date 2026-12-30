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
  // Its light theme's bars are near white. Top: menus, options and tabs. Left: tools. Right: the 290px panel column, the
  // strip of panel buttons beside it and the canvas's scrollbar. Bottom: the status bar and the other scrollbar.
  light: { surface: '#d6d6d6', field: '#e2e2e2', bars: { top: 94, left: 42, right: 348, bottom: 40 } },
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
    'photo.document.look', 'photo.document.open', 'photo.document.edit', 'photo.document.revert', 'photo.document.save',
  ],
} satisfies ModuleDefinition['manifest'];
