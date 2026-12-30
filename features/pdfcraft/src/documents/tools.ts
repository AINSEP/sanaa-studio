import { defineTool, exampleId, Refusal, type LiveEditors, type Risk } from '@sanaa/contracts';
import { editorSession, stem, type EditorSession } from '@sanaa/craft/editor';
import { checkSteps } from '@sanaa/craft/hygiene';
import { documentEditInput, documentInput, documentLookInput, documentOpenInput, documentSaveInput, pdfHygiene } from '../../contracts.js';
import { editPdf, lookAtPdf, type Deps as EngineDeps } from './run.js';

type Deps = EngineDeps & { editors: LiveEditors; signal: AbortSignal; version: string };
type Session = EditorSession & { deps: Deps };

const liveNotes = 'Works on the document open in the PdfCraft editor page, which must be visible in the owner\'s browser.';
const seeIt = ' Returns a picture of a page: look at it and check the result before answering.';

/** Tools that work on the PDF the owner has open, rather than on a copy of a Library file. */
export function documentTools(deps: Deps) {
  const session: Session = { ...editorSession({ ...deps, moduleId: 'pdfcraft' }), deps };
  const tools = [...changeTools(session), ...fileTools(session)];
  const derived: Readonly<Record<string, Risk>> = {
    'pdf.document.look': 'read', 'pdf.document.open': 'write', 'pdf.document.edit': 'write',
    'pdf.document.revert': 'write', 'pdf.document.save': 'write',
  };
  return { tools, derived };
}

function changeTools(session: Session) {
  return [
    defineTool({ id: 'pdf.document.look', risk: 'read', serialize: false,
      description: 'See the PDF that is open in the PdfCraft editor right now: its page count and a picture of one page.\nUse when: The owner asks about the document they have open, or before editing it.\nDon\'t use when: Looking at a Library file that is not open; use pdf.look, which works without the editor (pdf.inspect for its page count and properties).\nArguments: page (optional, 1-based, default 1). The page the owner is viewing is not known.\nReturns: Text with the page count, and a PNG image of that page.\nSide effects: None.\nFails when: unavailable if the editor page is not open and visible; invalid_input if the page does not exist.\nExample requests: "what is on page 2?"; "how long is the open document?".',
      keywords: ['see pdf', 'open document', 'current page', 'read open pdf'], usageNotes: liveNotes + seeIt,
      input: documentLookInput, example: {}, run: ({ page = 1 }, context) => session.run(context, async (editor, signal) => {
        const { bytes } = await editor.save();
        return picture(await lookAtPdf(session.deps, { bytes, page, signal }), 'The open document.');
      }) }),
    defineTool({ id: 'pdf.document.edit', risk: 'write', serialize: false,
      description: 'Run PdfCraft commands on the PDF that is open in the editor, keeping the owner\'s unsaved hand edits.\nUse when: The owner asks for a change to the document they are editing ("rotate page 1", "delete the last page").\nDon\'t use when: Making a new Library PDF from a Library file; use pdf.run_command. Undoing or redoing; use pdf.document.revert, never an undo command in steps.\nArguments: steps, one or more of { command, params }; any command from pdf.list_commands except text recognition, without doc. page (optional, 1-based, default 1) picks the page pictured afterwards.\nReturns: Text with the page count and the commands\' own output, and a PNG image of that page. Check the picture.\nSide effects: Replaces the open document with the edited one; nothing is saved to the Library. The editor\'s own undo history starts over; pdf.document.revert takes it back.\nFails when: unavailable if the editor is not open and visible, or the owner kept changing the document; invalid_input if PdfCraft refuses a command.\nExample requests: "rotate the first page"; "delete page 3".',
      keywords: ['edit open pdf', 'rotate page', 'delete page', 'change current document'], usageNotes: liveNotes + seeIt,
      input: documentEditInput, example: { steps: [{ command: 'file.properties', params: {} }] },
      run: ({ steps, page = 1 }, context) => session.run(context, async (editor, signal) => {
        checkSteps(steps, pdfHygiene);
        const result = await session.edit(editor, bytes => editPdf(session.deps, { bytes, steps, signal }));
        const shown = await lookAtPdf(session.deps, { bytes: result.bytes, page, signal });
        return picture(shown, 'Edited the open document.', result.texts);
      }) }),
    defineTool({ id: 'pdf.document.revert', risk: 'write', serialize: false,
      description: 'Take back AI edits (pdf.document.edit) on the open document, one per call, newest first.\nUse when: The owner wants an AI edit undone; to go back further, call it again. The editor\'s own Undo cannot reach these edits.\nDon\'t use when: Undoing something the owner did by hand; they use Undo in the editor.\nArguments: none.\nReturns: A short confirmation.\nSide effects: Replaces the open document with the one from before that edit. Only the newest edits are kept.\nFails when: unavailable if there is no AI edit left to take back, or the document changed since the newest one.\nExample requests: "undo that"; "undo the last three changes".',
      keywords: ['undo ai edit', 'undo', 'revert', 'put it back'], usageNotes: liveNotes,
      input: documentInput, example: {}, run: (_input, context) => session.run(context, async editor => {
        await session.revert(editor);
        return { reverted: true };
      }) }),
  ];
}

function fileTools(session: Session) {
  return [
    defineTool({ id: 'pdf.document.open', risk: 'write', serialize: false,
      description: 'Open a Library PDF in the PdfCraft editor in a new tab.\nUse when: The owner wants to work on a Library PDF in the editor.\nDon\'t use when: The file is already open; use pdf.document.look or pdf.document.edit.\nArguments: assetId (UUID of a PDF Library asset).\nReturns: The asset id and the document name.\nSide effects: Adds a document to the editor. The Library file is not changed.\nFails when: not_found if the asset is missing; invalid_input if it is not a PDF; unavailable if the editor page is not open and visible.\nExample requests: "open this PDF in the editor"; "load my contract".',
      keywords: ['open in editor', 'load library pdf', 'open pdf'], usageNotes: liveNotes,
      input: documentOpenInput, example: { assetId: exampleId }, run: ({ assetId }, context) => session.run(context, async editor => {
        const asset = await session.deps.services.library.read(assetId);
        if (asset.mime !== 'application/pdf') throw new Refusal('invalid_input', 'Choose a PDF from the Library.');
        const name = stem(asset.name) + '.pdf';
        await session.open(editor, { assetId, document: { name, bytes: await session.deps.files.read(asset.path) } });
        return { assetId, name };
      }) }),
    defineTool({ id: 'pdf.document.save', risk: 'write', serialize: false,
      description: 'Save the PDF open in the editor to the Library as a new item. The original Library file is never changed.\nUse when: The owner wants to keep the document as it is now.\nDon\'t use when: Rendering pages as images; use pdf.export.\nArguments: id (a new UUID for this save), name (optional Library name).\nReturns: The new Library asset IDs.\nSide effects: Adds one Library item.\nFails when: unavailable if the editor page is not open and visible; invalid_input if the Library refuses the file.\nExample requests: "save this to my library"; "keep this version".',
      keywords: ['save to library', 'keep document', 'save pdf'], usageNotes: liveNotes,
      input: documentSaveInput, example: { id: exampleId }, run: (input, context) => session.run(context, editor => session.save(editor, {
        ...input, extension: 'pdf', operation: 'pdf.document.save', engine: 'pdfcraft', write: session.deps.files.write,
      })) }),
  ];
}

/** A tool result the model can see: a few facts as text, then the page as an image block. */
function picture({ preview, page, pages }: Awaited<ReturnType<typeof lookAtPdf>>, note: string, output: readonly string[] = []) {
  const summary = JSON.stringify({ note, page, pages, ...(output.length ? { output } : {}) });
  return { content: [{ type: 'text', text: summary }, { type: 'image', mimeType: 'image/png', data: Buffer.from(preview).toString('base64') }] };
}
