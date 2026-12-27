import type { ModuleDefinition } from '@sanaa/contracts';

/** Studio translates the label and description using its English dictionary. */
export const anicraftManifest = {
  id: 'anicraft',
  label: 'AniCraft',
  description: 'Inspect, edit and export Library animations.',
  version: '0.1.0',
  toolNamespace: 'anim',
  routes: [{ path: '/modules/anicraft/overview', kind: 'workspace', label: 'AniCraft',
    viewKey: 'anicraft.overview', sidebar: { group: 'modules', order: 30, icon: 'play-circle-line' } }],
  slots: [],
  tools: ['anim.inspect', 'anim.export', 'anim.run_command', 'anim.create',
    'anim.list_commands', 'anim.describe_command', 'anim.job.get', 'anim.job.cancel'],
} satisfies ModuleDefinition['manifest'];
