import type { ModuleManifest } from '@sanaa/contracts';

/** Module listing copy uses keys from Studio's English dictionary. */
export const deckcraftManifest = {
  id: 'deckcraft',
  label: 'DeckCraft',
  description: 'Inspect and edit Library presentations, and export slides to PDF.',
  version: '0.1.0',
  toolNamespace: 'deck',
  routes: [{
    path: '/modules/deckcraft/overview', kind: 'workspace', label: 'DeckCraft', viewKey: 'deckcraft.page',
    sidebar: { group: 'modules', order: 30, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['deck.inspect', 'deck.export', 'deck.add_slide', 'deck.add_picture', 'deck.run_command', 'deck.list_commands', 'deck.describe_command', 'deck.job.get', 'deck.job.cancel'],
} satisfies ModuleManifest;
