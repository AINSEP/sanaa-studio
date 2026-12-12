import type { ModuleManifest } from '@sanaa/contracts';

/** Labels are keys in Studio's English dictionary. */
export const materialcraftManifest = {
  id: 'materialcraft',
  label: 'MaterialCraft',
  description: 'Inspect, create and export procedural materials.',
  version: '0.1.0',
  toolNamespace: 'material',
  routes: [],
  slots: [],
  tools: ['material.inspect', 'material.generate', 'material.export', 'material.run_command'],
} satisfies ModuleManifest;
