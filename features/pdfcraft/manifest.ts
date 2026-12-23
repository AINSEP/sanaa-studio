import type { CraftEditorPage, ModuleManifest } from '@sanaa/contracts';

/**
 * PdfCraft's own web build as Studio frames it: the only place that knows its page layout and file names.
 * `version` moves with the engine pin in `engine-artifact.ts`.
 */
export const pdfcraftPage = {
  moduleId: 'pdfcraft',
  version: '0.23.2',
  entry: 'index.html',
  // PdfCraft's own embedding mode: it opens and saves through messages with the page that frames it.
  query: 'host=parent',
  aliases: [],
  light: { surface: '#f1f1f3', field: '#ffffff' },
  // PdfCraft has its own tool columns on both sides and none for Studio to cover, so the chat sits beside it.
  panel: { width: 340, top: 0, place: 'beside' },
  colors: { surface: '#262628', field: '#1c1c1e' },
  // Its rows need about 900px: at this size they fit beside the chat on a laptop.
  zoom: 0.8,
} satisfies CraftEditorPage;

/** The label and description are English dictionary keys. */
export const pdfcraftManifest = {
  id: 'pdfcraft',
  label: 'PdfCraft',
  description: 'Inspect, merge, split, compress and export Library PDFs.',
  version: '0.1.0',
  toolNamespace: 'pdf',
  routes: [{
    path: '/modules/pdfcraft/editor', kind: 'workspace', label: 'PdfCraft', editor: pdfcraftPage,
    sidebar: { group: 'modules', order: 30, icon: 'file-pdf-line' },
  }, {
    path: '/modules/pdfcraft/documents', kind: 'workspace', label: 'PDF tools', viewKey: 'pdfcraft.page',
    sidebar: { group: 'modules', order: 31, icon: 'file-list-3-line' },
  }],
  slots: [],
  tools: ['pdf.inspect', 'pdf.look', 'pdf.from_images', 'pdf.merge', 'pdf.split', 'pdf.compress', 'pdf.export', 'pdf.ocr', 'pdf.run_command', 'pdf.list_commands', 'pdf.describe_command', 'pdf.job.get', 'pdf.job.cancel',
    'pdf.document.open', 'pdf.document.look', 'pdf.document.edit', 'pdf.document.revert', 'pdf.document.save'],
} satisfies ModuleManifest;
