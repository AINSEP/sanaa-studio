import type { ModuleManifest } from '@sanaa/contracts';

/** The label and description are English dictionary keys. */
export const pdfcraftManifest = {
  id: 'pdfcraft',
  label: 'PdfCraft',
  description: 'Inspect, merge, split, compress and export Library PDFs.',
  version: '0.1.0',
  toolNamespace: 'pdf',
  routes: [],
  slots: [],
  tools: ['pdf.inspect', 'pdf.merge', 'pdf.split', 'pdf.compress', 'pdf.export', 'pdf.ocr', 'pdf.run_command'],
} satisfies ModuleManifest;
