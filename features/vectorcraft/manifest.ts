import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * VectorCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const vectorcraftPage = {
  moduleId: 'vectorcraft',
  version: '0.27.0',
  entry: 'index.html',
  // VectorCraft's embedding mode: it opens and saves through messages with the page that frames it.
  query: 'host=parent',
  aliases: [],
  light: { surface: '#d6d6d6', field: '#e2e2e2' },
  // The chat covers its right-hand column of panels: from below the menu bar to above the two status rows.
  panel: { width: 347, top: 33, bottom: 48 },
  colors: { surface: '#535353', field: '#454545', dim: '#c8c8c8' },
} satisfies CraftEditorPage;

export const vectorcraftManifest = {
  id: 'vectorcraft',
  label: 'VectorCraft',
  description: 'Inspect and edit vector artwork, convert Library images and export SVG, PNG or PDF.',
  version: '0.1.0',
  toolNamespace: 'vector',
  routes: [{
    path: '/modules/vectorcraft/editor', kind: 'workspace', label: 'VectorCraft', editor: vectorcraftPage,
    sidebar: { group: 'modules', order: 20, icon: 'shape-line' },
  }, {
    path: '/modules/vectorcraft/workspace', kind: 'workspace', label: 'Vector tools', viewKey: 'vectorcraft.page',
    sidebar: { group: 'modules', order: 21, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['vector.inspect', 'vector.convert', 'vector.export', 'vector.run_command', 'vector.list_commands', 'vector.job.get', 'vector.job.cancel', 'vector.describe_command',
    'vector.document.open', 'vector.document.look', 'vector.document.edit', 'vector.document.revert', 'vector.document.save'],
} satisfies ModuleDefinition['manifest'];
