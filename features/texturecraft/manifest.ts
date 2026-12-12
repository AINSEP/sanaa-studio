import type { ModuleDefinition } from '@sanaa/contracts';

/** The label and description are English dictionary keys. */
export const texturecraftManifest = {
  id: 'texturecraft',
  label: 'TextureCraft',
  description: 'Create and inspect textures for 3D surfaces and export them as Library images.',
  version: '0.1.0',
  toolNamespace: 'texture',
  routes: [],
  slots: [],
  tools: ['texture.inspect', 'texture.generate', 'texture.export', 'texture.run_command'],
} satisfies ModuleDefinition['manifest'];
