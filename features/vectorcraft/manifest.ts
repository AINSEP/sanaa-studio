import type { ModuleDefinition } from '@sanaa/contracts';

export const vectorcraftManifest = {
  id: 'vectorcraft',
  label: 'VectorCraft',
  description: 'Inspect and edit vector artwork, convert Library images and export SVG, PNG or PDF.',
  version: '0.1.0',
  toolNamespace: 'vector',
  routes: [{
    path: '/modules/vectorcraft/workspace', kind: 'workspace', label: 'VectorCraft', viewKey: 'vectorcraft.page',
    sidebar: { group: 'modules', order: 20, icon: 'shape-line' },
  }],
  slots: [],
  tools: ['vector.inspect', 'vector.convert', 'vector.export', 'vector.run_command', 'vector.list_commands', 'vector.job.get', 'vector.job.cancel', 'vector.describe_command'],
} satisfies ModuleDefinition['manifest'];
