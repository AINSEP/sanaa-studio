import type { ModuleDefinition } from '@sanaa/contracts';

/** Studio resolves the label and description in its English dictionary. */
export const figcraftManifest = {
  id: 'figcraft',
  label: 'FigCraft',
  description: 'Inspect, edit, export and convert Library designs with FigCraft.',
  version: '0.1.0',
  toolNamespace: 'fig',
  routes: [],
  slots: [],
  tools: ['fig.inspect', 'fig.export', 'fig.convert', 'fig.run_command'] as const,
} satisfies ModuleDefinition['manifest'];
