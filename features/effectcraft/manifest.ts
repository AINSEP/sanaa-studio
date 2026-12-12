import type { ModuleDefinition } from '@sanaa/contracts';

export const effectcraftManifest = {
  id: 'effectcraft',
  label: 'EffectCraft',
  description: 'Apply visual effects to Library videos and export the results.',
  version: '0.1.0',
  toolNamespace: 'effect',
  routes: [{
    path: '/modules/effectcraft/overview', kind: 'workspace', label: 'EffectCraft', viewKey: 'effectcraft.page',
    sidebar: { group: 'modules', order: 20, icon: 'film-line' },
  }],
  slots: [],
  tools: ['effect.list', 'effect.apply', 'effect.export', 'effect.run_command', 'effect.list_commands', 'effect.describe_command', 'effect.job.get', 'effect.job.cancel'],
} satisfies ModuleDefinition['manifest'];
