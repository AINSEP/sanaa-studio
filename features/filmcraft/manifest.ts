import type { ModuleDefinition } from '@sanaa/contracts';

/** The label and description are keys in Studio's English dictionary. */
export const filmcraftManifest = {
  id: 'filmcraft',
  label: 'FilmCraft',
  description: 'Inspect, trim, join, transcode and export Library video with the optional FilmCraft engine.',
  version: '0.1.0',
  toolNamespace: 'film',
  routes: [{ path: '/modules/filmcraft/overview', kind: 'workspace', label: 'FilmCraft',
    viewKey: 'filmcraft.overview', sidebar: { group: 'modules', order: 20, icon: 'film-line' } }],
  slots: [],
  tools: ['film.inspect', 'film.trim', 'film.concat', 'film.transcode', 'film.export', 'film.run_command',
    'film.list_commands', 'film.describe_command', 'film.job.get', 'film.job.cancel'],
} satisfies ModuleDefinition['manifest'];
