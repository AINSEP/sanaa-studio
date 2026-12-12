import type { ModuleDefinition } from '@sanaa/contracts';

/** LightCraft's module catalog entry. Studio translates the label and description through en.json. */
export const lightcraftManifest = {
  id: 'lightcraft',
  label: 'LightCraft',
  description: 'Develop and export Library photos with LightCraft.',
  version: '0.1.0',
  toolNamespace: 'light',
  routes: [{
    path: '/modules/lightcraft/develop', kind: 'workspace', label: 'Develop photos', viewKey: 'lightcraft.page',
    sidebar: { group: 'modules', order: 20, icon: 'image-line' },
  }],
  slots: [],
  tools: ['light.inspect', 'light.apply', 'light.export', 'light.run_command', 'light.list_commands', 'light.describe_command', 'light.job.get', 'light.job.cancel'],
} satisfies ModuleDefinition['manifest'];
