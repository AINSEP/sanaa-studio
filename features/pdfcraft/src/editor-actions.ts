import { Refusal } from '@sanaa/contracts';
import type { ActionContext, DocumentEngineActions } from '@sanaa/craft/document-tools';
import { checkSteps } from '@sanaa/craft/hygiene';
import { openCopy } from '@sanaa/craft/open-copy';
import { pdfHygiene, recognitionCommands, recognitionHint } from '../contracts.js';
import { documentCommands } from './catalog.js';
import type { PdfEngine } from './ports.js';

const previewDpi = 96;
/** The engine reads the staged copy; the Library ID it answers with means nothing here. */
const openDocument = 'open-document';

/** PdfCraft's page takes no commands, so its engine edits a copy of the open PDF and pictures one of its pages. */
export function pdfEditorActions(engine: PdfEngine): DocumentEngineActions {
  const copy = openCopy(engine, { extension: 'pdf', mime: 'application/pdf' });
  const look = async (bytes: Uint8Array, context: ActionContext, page = 1) => {
    const { pages } = await copy.inspect(bytes, openDocument, context);
    if (page > pages) throw new Refusal('invalid_input', 'The document has ' + pages + ' pages.');
    const step = { command: 'export.image', params: { format: 'png', dpi: previewDpi, pages: [page] } };
    const picture = await copy.run(bytes, { format: 'png', operation: 'pdf.export', steps: [step], input: { documentCommands } }, context);
    return { picture: picture.first, text: JSON.stringify({ page, pages }) };
  };
  return {
    look,
    async edit({ bytes, steps, page }, context) {
      if (steps.some(step => recognitionCommands.has(step.command))) throw new Refusal('invalid_input', recognitionHint);
      checkSteps(steps, pdfHygiene);
      const edited = await copy.run(bytes, { format: 'pdf', operation: 'pdf.run_command', steps, input: { documentCommands } }, context);
      return { ...await look(edited.first, context, page), bytes: edited.first, output: edited.texts };
    },
  };
}
