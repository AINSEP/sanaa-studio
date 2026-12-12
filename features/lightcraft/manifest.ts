import type { ModuleDefinition } from '@sanaa/contracts';

/** LightCraft's module catalog entry. Studio translates the label and description through en.json. */
export const lightcraftManifest = {
  id: 'lightcraft',
  label: 'LightCraft',
  description: 'Develop and export Library photos with LightCraft.',
  version: '0.1.0',
  toolNamespace: 'light',
  routes: [],
  slots: [],
  tools: ['light.inspect', 'light.apply', 'light.export', 'light.run_command'],
} satisfies ModuleDefinition['manifest'];
