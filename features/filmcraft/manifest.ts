import type { CraftEditorPage, ModuleDefinition } from '@sanaa/contracts';

/**
 * FilmCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const filmcraftPage = {
  moduleId: 'filmcraft',
  version: '0.21.1',
  entry: 'index.html',
  // FilmCraft's own embedding mode: it opens and saves through messages with the page that frames it.
  query: 'host=parent',
  aliases: [],
  light: { surface: '#e8e8e8', field: '#fafafa' },
  // FilmCraft keeps the whole width and the chat lies over its right end, below its menu row (38 px). The column is
  // the chat's own width, so the frame never narrows for it. Controls in the top row uncovers that end.
  panel: { width: 360, top: 38, place: 'over' },
  colors: { surface: '#1d1d1d', field: '#0e0e0e' },
  // Narrower than this, FilmCraft draws its menus over each other and its Discord button over them, so it is drawn
  // smaller. Its own UI Scale cannot do this: it is in screen pixels, so it halves the size on a Retina screen.
  fit: { width: 1100, minZoom: 0.7 },
} satisfies CraftEditorPage;

/** The label and description are keys in Studio's English dictionary. */
export const filmcraftManifest = {
  id: 'filmcraft',
  label: 'FilmCraft',
  description: 'Inspect, trim, join, transcode and export Library video with the optional FilmCraft engine.',
  version: '0.1.0',
  toolNamespace: 'film',
  routes: [{
    path: '/modules/filmcraft/editor', kind: 'workspace', label: 'FilmCraft', editor: filmcraftPage,
    sidebar: { group: 'modules', order: 20, icon: 'film-line' },
  }, {
    path: '/modules/filmcraft/overview', kind: 'workspace', label: 'Video tools', viewKey: 'filmcraft.overview',
    sidebar: { group: 'modules', order: 21, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['film.inspect', 'film.trim', 'film.concat', 'film.transcode', 'film.export', 'film.run_command',
    'film.list_commands', 'film.describe_command', 'film.job.get', 'film.job.cancel',
    'film.document.open', 'film.document.look', 'film.document.edit', 'film.document.revert', 'film.document.save'],
} satisfies ModuleDefinition['manifest'];
