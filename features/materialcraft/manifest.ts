import type { ModuleManifest } from '@sanaa/contracts';

/** Labels are keys in Studio's English dictionary. */
export const materialcraftManifest = {
  id: 'materialcraft',
  label: 'MaterialCraft',
  description: 'Inspect, create and export procedural materials.',
  version: '0.1.0',
  toolNamespace: 'material',
  routes: [{
    path: '/modules/materialcraft/workspace', kind: 'workspace', label: 'MaterialCraft', viewKey: 'materialcraft.page',
    sidebar: { group: 'modules', order: 30, icon: 'stack-line' },
  }],
  slots: [],
  tools: ['material.inspect', 'material.generate', 'material.export', 'material.run_command', 'material.list_commands', 'material.job.get', 'material.job.cancel', 'material.describe_command'],
} satisfies ModuleManifest;
