import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * DesignCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const designcraftPage = {
  moduleId: 'designcraft',
  version: '0.23.0',
  entry: 'index.html',
  aliases: [],
  // Its right-hand column (Properties and Layers) is 260 px wide at every window size and starts below the menu row.
  panel: { width: 260, top: 33, place: 'over' },
  light: { surface: '#f0f0f0', field: '#ffffff' },
  colors: { surface: '#535353', field: '#454545', dim: '#c8c8c8' },
} satisfies CraftEditorPage;

/** The label and description are keys in Studio's English dictionary. */
export const designcraftManifest = {
  id: 'designcraft',
  label: 'DesignCraft',
  description: 'Inspect page layouts, export PDFs and convert DesignCraft and InDesign files.',
  version: '0.1.0',
  toolNamespace: 'design',
  routes: [{
    path: '/modules/designcraft/editor', kind: 'workspace', label: 'DesignCraft', editor: designcraftPage,
    sidebar: { group: 'modules', order: 30, icon: 'file-text-line' },
  }, {
    path: '/modules/designcraft/documents', kind: 'workspace', label: 'Page layout tools', viewKey: 'designcraft.documents',
    sidebar: { group: 'modules', order: 31, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['design.inspect', 'design.export', 'design.convert', 'design.run_command', 'design.create',
    'design.job.get', 'design.job.cancel', 'design.list_commands', 'design.describe_command',
    'design.document.open', 'design.document.look', 'design.document.edit', 'design.document.revert', 'design.document.save'],
} satisfies ModuleDefinition['manifest'];
