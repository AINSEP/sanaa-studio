import type { ModuleManifest } from '@sanaa/contracts';

/** The label and description are English dictionary keys. */
export const pdfcraftManifest = {
  id: 'pdfcraft',
  label: 'PdfCraft',
  description: 'Inspect, merge, split, compress and export Library PDFs.',
  version: '0.1.0',
  toolNamespace: 'pdf',
  routes: [{
    path: '/modules/pdfcraft/documents', kind: 'workspace', label: 'PDF tools', viewKey: 'pdfcraft.page',
    sidebar: { group: 'modules', order: 30, icon: 'file-pdf-line' },
  }],
  slots: [],
  tools: ['pdf.inspect', 'pdf.merge', 'pdf.split', 'pdf.compress', 'pdf.export', 'pdf.ocr', 'pdf.run_command', 'pdf.list_commands', 'pdf.describe_command', 'pdf.job.get', 'pdf.job.cancel'],
} satisfies ModuleManifest;
