import type { ModuleDefinition } from '@sanaa/contracts';

/** The label and description are English dictionary keys. */
export const texturecraftManifest = {
  id: 'texturecraft',
  label: 'TextureCraft',
  description: 'Create and inspect textures for 3D surfaces and export them as Library images.',
  version: '0.1.0',
  toolNamespace: 'texture',
  routes: [{
    path: '/modules/texturecraft/edit', kind: 'workspace', label: 'TextureCraft', viewKey: 'texturecraft.edit',
    sidebar: { group: 'modules', order: 41, icon: 'image-line' },
  }],
  slots: [],
  tools: ['texture.inspect', 'texture.generate', 'texture.export', 'texture.run_command', 'texture.job.get', 'texture.job.cancel',
    'texture.list_commands', 'texture.describe_command'],
} satisfies ModuleDefinition['manifest'];
