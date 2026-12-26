import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * TextureCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const texturecraftPage = {
  moduleId: 'texturecraft',
  version: '0.7.4',
  entry: 'index.html',
  aliases: [],
  // Its panels have a strip of buttons to their right, which a chat over the column would cover, so the chat sits beside.
  panel: { width: 340, top: 0, place: 'beside' },
  light: { surface: '#e6e9ee', field: '#f3f5f8' },
  colors: { surface: '#1b1f27', field: '#272c36' },
} satisfies CraftEditorPage;

/** The label and description are English dictionary keys. */
export const texturecraftManifest = {
  id: 'texturecraft',
  label: 'TextureCraft',
  description: 'Create and inspect textures for 3D surfaces and export them as Library images.',
  version: '0.1.0',
  toolNamespace: 'texture',
  routes: [{
    path: '/modules/texturecraft/editor', kind: 'workspace', label: 'TextureCraft', editor: texturecraftPage,
    sidebar: { group: 'modules', order: 41, icon: 'image-line' },
  }, {
    path: '/modules/texturecraft/edit', kind: 'workspace', label: 'Texture tools', viewKey: 'texturecraft.edit',
    sidebar: { group: 'modules', order: 42, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['texture.inspect', 'texture.generate', 'texture.export', 'texture.run_command', 'texture.job.get', 'texture.job.cancel',
    'texture.list_commands', 'texture.describe_command',
    'texture.document.open', 'texture.document.look', 'texture.document.edit', 'texture.document.revert', 'texture.document.save'],
} satisfies ModuleDefinition['manifest'];
