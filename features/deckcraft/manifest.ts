import type { CraftEditorPage, ModuleManifest } from '@sanaa/contracts';

/**
 * DeckCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const deckcraftPage = {
  moduleId: 'deckcraft',
  version: '0.20.0',
  entry: 'index.html',
  // DeckCraft's own embedding mode: it opens and saves through messages with the page that frames it.
  query: 'host=parent',
  aliases: [],
  light: { surface: '#f0f0f0', field: '#ffffff' },
  // The ribbon and the slide take the whole width, so the chat sits beside them.
  panel: { width: 340, top: 0, place: 'beside' },
} satisfies CraftEditorPage;

/** Module listing copy uses keys from Studio's English dictionary. */
export const deckcraftManifest = {
  id: 'deckcraft',
  label: 'DeckCraft',
  description: 'Inspect and edit Library presentations, and export slides to PDF.',
  version: '0.1.0',
  toolNamespace: 'deck',
  routes: [{
    path: '/modules/deckcraft/editor', kind: 'workspace', label: 'DeckCraft', editor: deckcraftPage,
    sidebar: { group: 'modules', order: 30, icon: 'slideshow-3-line' },
  }, {
    path: '/modules/deckcraft/overview', kind: 'workspace', label: 'Presentation tools', viewKey: 'deckcraft.page',
    sidebar: { group: 'modules', order: 31, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['deck.inspect', 'deck.export', 'deck.add_slide', 'deck.add_picture', 'deck.run_command', 'deck.list_commands', 'deck.describe_command', 'deck.job.get', 'deck.job.cancel',
    'deck.document.open', 'deck.document.look', 'deck.document.edit', 'deck.document.revert', 'deck.document.save'],
} satisfies ModuleManifest;
