import type { ModuleManifest } from '@sanaa/contracts';

/** Module listing copy uses keys from Studio's English dictionary. */
export const deckcraftManifest = {
  id: 'deckcraft',
  label: 'DeckCraft',
  description: 'Inspect and edit Library presentations, and export slides to PDF.',
  version: '0.1.0',
  toolNamespace: 'deck',
  routes: [],
  slots: [],
  tools: ['deck.inspect', 'deck.export', 'deck.add_slide', 'deck.run_command'],
} satisfies ModuleManifest;
