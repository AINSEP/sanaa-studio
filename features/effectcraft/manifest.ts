import type { ModuleDefinition } from '@sanaa/contracts';

export const effectcraftManifest = {
  id: 'effectcraft',
  label: 'EffectCraft',
  description: 'Apply visual effects to Library videos and export the results.',
  version: '0.1.0',
  toolNamespace: 'effect',
  routes: [],
  slots: [],
  tools: ['effect.list', 'effect.apply', 'effect.export', 'effect.run_command'],
} satisfies ModuleDefinition['manifest'];
