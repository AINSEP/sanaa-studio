import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * FigCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const figcraftPage = {
  moduleId: 'figcraft',
  version: '0.21.0',
  entry: 'index.html',
  // FigCraft's embedding mode opens and saves through messages; `control` publishes `window.figcraft` for commands.
  query: 'host=parent&control',
  aliases: [],
  light: { surface: '#f5f5f5', field: '#ffffff' },
  // Its right-hand column is narrower than the chat, so the chat sits beside the editor.
  panel: { width: 340, top: 0, place: 'beside' },
} satisfies CraftEditorPage;

/** Studio resolves the label and description in its English dictionary. */
export const figcraftManifest = {
  id: 'figcraft',
  label: 'FigCraft',
  description: 'Inspect, edit, export and convert Library designs with FigCraft.',
  version: '0.1.0',
  toolNamespace: 'fig',
  routes: [{
    path: '/modules/figcraft/editor', kind: 'workspace', label: 'FigCraft', editor: figcraftPage,
    sidebar: { group: 'modules', order: 20, icon: 'shapes-line' },
  }, {
    path: '/modules/figcraft/documents', kind: 'workspace', label: 'Design tools', viewKey: 'figcraft.documents',
    sidebar: { group: 'modules', order: 21, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['fig.inspect', 'fig.export', 'fig.convert', 'fig.run_command',
    'fig.job.get', 'fig.job.cancel', 'fig.list_commands', 'fig.describe_command',
    'fig.document.open', 'fig.document.look', 'fig.document.edit', 'fig.document.revert', 'fig.document.save'] as const,
} satisfies ModuleDefinition['manifest'];
