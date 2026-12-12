import type { ModuleDefinition } from '@sanaa/contracts';

/** Module metadata. The label and description are English dictionary keys. */
export const soundcraftManifest = {
  id: 'soundcraft',
  label: 'SoundCraft',
  description: 'Inspect, trim, mix and export Library audio.',
  version: '0.1.0',
  toolNamespace: 'sound',
  routes: [{
    path: '/modules/soundcraft/edit', kind: 'workspace', label: 'SoundCraft', viewKey: 'soundcraft.edit',
    sidebar: { group: 'modules', order: 40, icon: 'music-line' },
  }],
  slots: [],
  tools: ['sound.inspect', 'sound.trim', 'sound.mix', 'sound.export', 'sound.run_command', 'sound.job.get', 'sound.job.cancel',
    'sound.list_commands', 'sound.describe_command'],
} satisfies ModuleDefinition['manifest'];
