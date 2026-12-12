import type { ModuleDefinition } from '@sanaa/contracts';

export const vectorcraftManifest = {
  id: 'vectorcraft',
  label: 'VectorCraft',
  description: 'Inspect and edit vector artwork, convert Library images and export SVG, PNG or PDF.',
  version: '0.1.0',
  toolNamespace: 'vector',
  routes: [],
  slots: [],
  tools: ['vector.inspect', 'vector.convert', 'vector.export', 'vector.run_command'],
} satisfies ModuleDefinition['manifest'];
