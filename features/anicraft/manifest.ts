import type { ModuleDefinition } from '@sanaa/contracts';

/** Studio translates the label and description using its English dictionary. */
export const anicraftManifest = {
  id: 'anicraft',
  label: 'AniCraft',
  description: 'Inspect, edit and export Library animations.',
  version: '0.1.0',
  toolNamespace: 'anim',
  routes: [],
  slots: [],
  tools: ['anim.inspect', 'anim.export', 'anim.run_command'],
} satisfies ModuleDefinition['manifest'];
