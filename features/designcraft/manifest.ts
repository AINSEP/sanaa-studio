import type { ModuleDefinition } from '@sanaa/contracts';

/** The label and description are keys in Studio's English dictionary. */
export const designcraftManifest = {
  id: 'designcraft',
  label: 'DesignCraft',
  description: 'Inspect page layouts, export PDFs and convert DesignCraft and InDesign files.',
  version: '0.1.0',
  toolNamespace: 'design',
  routes: [{
    path: '/modules/designcraft/documents', kind: 'workspace', label: 'DesignCraft', viewKey: 'designcraft.documents',
    sidebar: { group: 'modules', order: 30, icon: 'file-text-line' },
  }],
  slots: [],
  tools: ['design.inspect', 'design.export', 'design.convert', 'design.run_command',
    'design.job.get', 'design.job.cancel', 'design.list_commands', 'design.describe_command'],
} satisfies ModuleDefinition['manifest'];
