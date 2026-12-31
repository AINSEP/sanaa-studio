import { defineTool, exampleId, psdMime, Refusal, type LiveEditors, type ModuleAsset, type ModuleServices, type Risk } from '@sanaa/contracts';
import { atStep, withShape } from '@sanaa/craft/catalog';
import { editorSession, stem, type EditorSession } from '@sanaa/craft/editor';
import { documentEditInput, documentInput, documentOpenInput, documentSaveInput, type EditedDocument } from '../../contracts.js';
import { listingFor } from '../catalog.js';
import { engineOutput } from '@sanaa/craft/output';
import { checkSteps, onlyQueries } from '../command-checks.js';
import type { AnyEngineStep, PhotoEngine } from '../ports.js';

type Deps = { engine: PhotoEngine; services: ModuleServices; editors: LiveEditors; signal: AbortSignal; version: string };
type Session = EditorSession & { deps: Deps };

const extensions: Readonly<Record<string, string>> = { [psdMime]: 'psd', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const liveNotes = 'Works on the document open in the PhotoCraft editor page, which must be visible in the owner\'s browser.';
const seeIt = ' Returns a picture of the canvas: look at it and check the result before answering.';

/** Tools that work on the document the owner has open, rather than on a copy of a Library file. */
export function documentTools(deps: Deps) {
  const session: Session = { ...editorSession({ ...deps, moduleId: 'photocraft' }), deps };
  const tools = [...changeTools(session), ...fileTools(session)];
  const derived: Readonly<Record<string, Risk>> = {
    'photo.document.look': 'read', 'photo.document.open': 'write', 'photo.document.edit': 'write',
    'photo.document.revert': 'write', 'photo.document.save': 'write',
  };
  return { tools, derived };
}

function changeTools(session: Session) {
  return [
    defineTool({ id: 'photo.document.look', risk: 'read', serialize: false,
      description: 'See the document that is open in the PhotoCraft editor right now: its layers and a picture of the canvas.\nUse when: The owner asks about what is on the canvas, or before editing to learn the layer names.\nDon\'t use when: Asking about a Library file that is not open; use photo.inspect.\nArguments: none.\nReturns: Text with size and layers, and a PNG image of the canvas.\nSide effects: None.\nFails when: unavailable if the editor page is not open and visible, or PhotoCraft is not ready.\nExample requests: "what is on my canvas?"; "which layers does this have?".',
      keywords: ['see canvas', 'open document', 'layers', 'current image'], usageNotes: liveNotes + seeIt,
      input: documentInput, example: {}, run: (_input, context) => session.run(context, async (editor, signal) => {
        const { bytes } = await editor.save();
        return picture(await session.deps.engine.document({ bytes, steps: [], signal }), 'The open document.');
      }) }),
    defineTool({ id: 'photo.document.edit', risk: 'write', serialize: false,
      description: 'Run PhotoCraft commands on the document that is open in the editor, keeping its layers and the owner\'s unsaved hand edits.\nUse when: The owner asks for a change to what they are editing ("invert it", "blur the background layer").\nDon\'t use when: Making a new Library image from a Library file; use photo.run_command. Undoing or redoing; use photo.document.revert, never an undo command in steps.\nArguments: steps, one or more of { command, params }; any command from photo.list_commands. The top layer is active when the steps start, so select the layer you mean first with { "command": "layer.select", "params": { "layer": "Name" or id } }.\nReturns: For queries alone, the command answers as untrusted data. For edits, size, layers and a PNG image. Check the picture.\nSide effects: Queries alone leave the document and undo history unchanged. An edit replaces the open document; nothing is saved to the Library. The editor\'s own undo history starts over; photo.document.revert takes it back.\nFails when: unavailable if the editor is not open and visible, or the owner kept changing the document; invalid_input if PhotoCraft refuses a command.\nExample requests: "invert it"; "blur the background layer".',
      keywords: ['edit open photo', 'change canvas', 'invert', 'blur layer', 'adjust current image'], usageNotes: liveNotes + seeIt,
      input: documentEditInput, example: { steps: [{ command: 'image.adjustments.invert', params: {} }] },
      run: ({ steps }, context) => session.run(context, async (editor, signal) => {
        checkSteps(steps);
        if (onlyQueries(steps)) return queryDocument(session.deps, (await editor.save()).bytes, { steps, signal });
        // Several steps run in one engine launch, so the failed one is known only when there is one.
        const only = steps.length === 1 ? steps[0]?.command : undefined;
        const result = await session.edit(editor, bytes => session.deps.engine.document({ bytes, steps, signal }), steps.length)
          .catch((error: unknown) => { throw withShape(atStep(error, only), listingFor(session.deps.version)); });
        return picture(result, 'Edited the open document.');
      }) }),
    defineTool({ id: 'photo.document.revert', risk: 'write', serialize: false,
      description: 'Take back AI edits (photo.document.edit) on the open document, one per call, newest first.\nUse when: The owner wants an AI edit undone; to go back further, call it again. The editor\'s own Undo cannot reach these edits.\nDon\'t use when: Undoing something the owner did by hand; they use Undo in the editor.\nArguments: none.\nReturns: A short confirmation.\nSide effects: Replaces the open document with the one from before that edit. Only the newest edits are kept.\nFails when: unavailable if there is no AI edit left to take back, or the document changed since the newest one.\nExample requests: "undo that"; "undo the last three changes".',
      keywords: ['undo ai edit', 'undo', 'revert', 'put it back'], usageNotes: liveNotes,
      input: documentInput, example: {}, run: (_input, context) => session.run(context, async editor => {
        await session.revert(editor);
        return { reverted: true };
      }) }),
  ];
}

function fileTools(session: Session) {
  return [
    defineTool({ id: 'photo.document.open', risk: 'write', serialize: false,
      description: 'Open a Library image or PSD in the PhotoCraft editor as a new document.\nUse when: The owner wants to work on a Library file in the editor.\nDon\'t use when: The file is already open; use photo.document.look or photo.document.edit.\nArguments: assetId (UUID of a PNG, JPEG, WebP or PSD Library asset).\nReturns: The asset id and the document name.\nSide effects: Adds a document to the editor. The Library file is not changed.\nFails when: not_found if the asset is missing; invalid_input for another file type; unavailable if the editor page is not open.\nExample requests: "open this photo in the editor"; "load my poster PSD".',
      keywords: ['open in editor', 'load library image', 'open psd'], usageNotes: liveNotes,
      input: documentOpenInput, example: { assetId: exampleId }, run: ({ assetId }, context) => session.run(context, async editor => {
        const asset = await session.deps.services.library.read(assetId);
        const name = documentName(asset);
        await session.open(editor, { caller: context.caller, assetId, document: { name, bytes: await session.deps.engine.files.read(asset.path) } });
        return { assetId, name };
      }) }),
    defineTool({ id: 'photo.document.save', risk: 'write', serialize: false,
      description: 'Save the document open in the editor to the Library as a new layered PSD. The original Library file is never changed.\nUse when: The owner wants to keep what is on the canvas.\nDon\'t use when: Exporting a flat PNG or JPEG of a Library image or PSD; use photo.export. For a PNG of the canvas, save here first, then photo.export the new PSD.\nArguments: id (a new UUID for this save), name (optional Library name).\nReturns: The new Library asset IDs.\nSide effects: Adds one Library item.\nFails when: unavailable if the editor page is not open and visible; invalid_input if the Library refuses the file.\nExample requests: "save this to my library"; "keep this version".',
      keywords: ['save to library', 'keep document', 'save psd'], usageNotes: liveNotes,
      input: documentSaveInput, example: { id: exampleId }, run: (input, context) => session.run(context, editor => session.save(editor, {
        ...input, extension: 'psd', operation: 'photo.document.save', engine: 'photocraft', write: session.deps.engine.files.write,
      })) }),
  ];
}

/** The confined catalog runner returns each answer. Its temporary export never goes back to the editor. */
async function queryDocument({ services, engine }: Deps, bytes: Uint8Array, { steps, signal }: { steps: readonly AnyEngineStep[]; signal: AbortSignal }) {
  const staging = await services.staging();
  try {
    const source = { path: staging.directory + '/snapshot.psd', mime: psdMime };
    await engine.files.write(source.path, bytes);
    const result = await engine.runAny({ source, steps, signal, format: 'png', output: staging.directory + '/result.png', progress() {} });
    return { note: 'The open document is unchanged.', output: engineOutput(steps, result.output) };
  } finally { await staging.dispose(); }
}

function documentName({ name, mime }: ModuleAsset) {
  const extension = extensions[mime];
  if (!extension) throw new Refusal('invalid_input', 'Open a PSD, PNG, JPEG or WebP image.');
  return stem(name) + '.' + extension;
}

/** A tool result the model can see: a few facts as text, then the canvas as an image block. */
function picture({ preview, width, height, layers }: EditedDocument, note: string) {
  const summary = JSON.stringify({ note, width, height, layers });
  return { content: [{ type: 'text', text: summary }, { type: 'image', mimeType: 'image/png', data: Buffer.from(preview).toString('base64') }] };
}
