import {
  defineTool, exampleId, psdMime, Refusal, type LiveEditorDocument, type LiveEditors, type ModuleAsset, type ModuleServices, type Risk,
} from '@sanaa/contracts';
import { documentEditInput, documentInput, documentOpenInput, documentSaveInput, type EditedDocument } from '../../contracts.js';
import { checkSteps } from '../command-checks.js';
import { editOpenDocument, revertOpenDocument, type Undo } from './edits.js';
import type { PhotoEngine } from '../ports.js';

type Deps = { engine: PhotoEngine; services: ModuleServices; editors: LiveEditors; signal: AbortSignal; version: string };
type Context = { signal?: AbortSignal };
type Work<T> = (editor: LiveEditorDocument, signal: AbortSignal) => Promise<T>;
/** One activation's open document: calls on it run one at a time, and the last AI edit can be taken back. */
type Session = { deps: Deps; queue: Promise<unknown>; undo?: Undo; source?: { assetId: string; name: string } };

const extensions: Readonly<Record<string, string>> = { [psdMime]: 'psd', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const liveNotes = 'Works on the document open in the PhotoCraft editor page, which must be visible in the owner\'s browser.';
const seeIt = ' Returns a picture of the canvas: look at it and check the result before answering.';

/** Tools that work on the document the owner has open, rather than on a copy of a Library file. */
export function documentTools(deps: Deps) {
  const session: Session = { deps, queue: Promise.resolve() };
  const tools = [...changeTools(session), ...fileTools(session)];
  const derived: Readonly<Record<string, Risk>> = {
    'photo.document.look': 'read', 'photo.document.open': 'write', 'photo.document.edit': 'write',
    'photo.document.revert': 'write', 'photo.document.save': 'write',
  };
  return { tools, derived };
}

function withEditor<T>(session: Session, context: Context, work: Work<T>): Promise<T> {
  const { editors, version, signal: moduleSignal } = session.deps;
  const signal = AbortSignal.any([moduleSignal, ...context.signal ? [context.signal] : []]);
  const result = session.queue.then(async () => {
    signal.throwIfAborted();
    return work(await editors.connect({ moduleId: 'photocraft', version, signal }), signal);
  });
  session.queue = result.catch(() => undefined);
  return result;
}

function changeTools(session: Session) {
  return [
    defineTool({ id: 'photo.document.look', risk: 'read', serialize: false,
      description: 'See the document that is open in the PhotoCraft editor right now: its layers and a picture of the canvas.\nUse when: The owner asks about what is on the canvas, or before editing to learn the layer names.\nDon\'t use when: Asking about a Library file that is not open; use photo.inspect.\nArguments: none.\nReturns: Text with size and layers, and a PNG image of the canvas.\nSide effects: None.\nFails when: unavailable if the editor page is not open and visible, or PhotoCraft is not ready.\nExample requests: "what is on my canvas?"; "which layers does this have?".',
      keywords: ['see canvas', 'open document', 'layers', 'current image'], usageNotes: liveNotes + seeIt,
      input: documentInput, example: {}, run: (_input, context) => withEditor(session, context, async (editor, signal) => {
        const { bytes } = await editor.save();
        return picture(await session.deps.engine.document({ bytes, steps: [], signal }), 'The open document.');
      }) }),
    defineTool({ id: 'photo.document.edit', risk: 'write', serialize: false,
      description: 'Run PhotoCraft commands on the document that is open in the editor, keeping its layers and the owner\'s unsaved hand edits.\nUse when: The owner asks for a change to what they are editing ("invert it", "blur the background layer").\nDon\'t use when: Making a new Library image from a Library file; use photo.run_command.\nArguments: steps, 1 to 8 of { command, params }; any command from photo.list_commands. The top layer is active when the steps start, so select the layer you mean first with { "command": "layer.select", "params": { "layer": "Name" or id } }.\nReturns: Text with size and layers, and a PNG image of the result. Check the picture.\nSide effects: Replaces the open document with the edited one; nothing is saved to the Library. The editor\'s own undo history starts over; photo.document.revert takes this edit back.\nFails when: unavailable if the editor is not open and visible, or the owner kept changing the document; invalid_input if PhotoCraft refuses a command.\nExample requests: "invert it"; "blur the background layer".',
      keywords: ['edit open photo', 'change canvas', 'invert', 'blur layer', 'adjust current image'], usageNotes: liveNotes + seeIt,
      input: documentEditInput, example: { steps: [{ command: 'image.adjustments.invert', params: {} }] },
      run: ({ steps }, context) => withEditor(session, context, async (editor, signal) => {
        checkSteps(steps);
        const { result, undo } = await editOpenDocument({ engine: session.deps.engine, editor, steps, signal });
        session.undo = undo;
        return picture(result, 'Edited the open document.');
      }) }),
    defineTool({ id: 'photo.document.revert', risk: 'write', serialize: false,
      description: 'Take back the last photo.document.edit on the open document.\nUse when: The owner dislikes the last AI edit. The editor\'s own Undo cannot reach it.\nDon\'t use when: Undoing something the owner did by hand; they use Undo in the editor.\nArguments: none.\nReturns: A short confirmation.\nSide effects: Replaces the open document with the one from before the last AI edit.\nFails when: unavailable if there is no AI edit to take back, or the document changed since it.\nExample requests: "undo that"; "put it back".',
      keywords: ['undo ai edit', 'revert', 'put it back'], usageNotes: liveNotes,
      input: documentInput, example: {}, run: (_input, context) => withEditor(session, context, async editor => {
        if (!session.undo) throw new Refusal('unavailable', 'There is no AI edit to take back.');
        await revertOpenDocument(editor, session.undo);
        delete session.undo;
        return { reverted: true };
      }) }),
  ];
}

function fileTools(session: Session) {
  return [
    defineTool({ id: 'photo.document.open', risk: 'write', serialize: false,
      description: 'Open a Library image or PSD in the PhotoCraft editor as a new document.\nUse when: The owner wants to work on a Library file in the editor.\nDon\'t use when: The file is already open; use photo.document.look or photo.document.edit.\nArguments: assetId (UUID of a PNG, JPEG, WebP or PSD Library asset).\nReturns: The asset id and the document name.\nSide effects: Adds a document to the editor. The Library file is not changed.\nFails when: not_found if the asset is missing; invalid_input for another file type; unavailable if the editor page is not open.\nExample requests: "open this photo in the editor"; "load my poster PSD".',
      keywords: ['open in editor', 'load library image', 'open psd'], usageNotes: liveNotes,
      input: documentOpenInput, example: { assetId: exampleId }, run: ({ assetId }, context) => withEditor(session, context, async editor => {
        const asset = await session.deps.services.library.read(assetId);
        const name = documentName(asset);
        await editor.open({ name, bytes: await session.deps.engine.files.read(asset.path) });
        session.source = { assetId, name };
        delete session.undo;
        return { assetId, name };
      }) }),
    defineTool({ id: 'photo.document.save', risk: 'write', serialize: false,
      description: 'Save the document open in the editor to the Library as a new layered PSD. The original Library file is never changed.\nUse when: The owner wants to keep what is on the canvas.\nDon\'t use when: Exporting a flat PNG or JPEG of a Library image; use photo.export.\nArguments: id (a new UUID for this save), name (optional Library name).\nReturns: The new Library asset IDs.\nSide effects: Adds one Library item.\nFails when: unavailable if the editor page is not open and visible; invalid_input if the Library refuses the file.\nExample requests: "save this to my library"; "keep this version".',
      keywords: ['save to library', 'keep document', 'save psd'], usageNotes: liveNotes,
      input: documentSaveInput, example: { id: exampleId }, run: (input, context) => withEditor(session, context, editor => saveToLibrary(session, editor, input)) }),
  ];
}

function documentName({ name, mime }: ModuleAsset) {
  const extension = extensions[mime];
  if (!extension) throw new Refusal('invalid_input', 'Open a PSD, PNG, JPEG or WebP image.');
  return stem(name) + '.' + extension;
}

async function saveToLibrary({ deps, source }: Session, editor: LiveEditorDocument, { id, name }: { id: string; name?: string }) {
  const document = await editor.save();
  const staging = await deps.services.staging();
  try {
    const path = staging.directory + '/document.psd';
    await deps.engine.files.write(path, document.bytes);
    const provenance = { sourceIds: sourceIds(source, document.name), operation: 'photo.document.save', params: { engine: 'photocraft', version: deps.version } };
    const filed = await deps.services.library.publishMany({ outputs: [{ id, name: psdName(name ?? document.name), path, provenance }] });
    // The item is already filed: a page that cannot be told only keeps warning before it is left.
    await editor.saved(document.name).catch(() => undefined);
    return { ...filed };
  } finally {
    await staging.dispose();
  }
}

/** The opened asset is the source only while the active document still carries its name. */
function sourceIds(source: Session['source'], active: string) {
  return source && stem(source.name) === stem(active) ? [source.assetId] : [];
}

const stem = (name: string) => name.replace(/\.(psd|png|jpe?g|webp)$/i, '');
const psdName = (name: string) => stem(name) + '.psd';

/** A tool result the model can see: a few facts as text, then the canvas as an image block. */
function picture({ preview, width, height, layers }: EditedDocument, note: string) {
  const summary = JSON.stringify({ note, width, height, layers });
  return { content: [{ type: 'text', text: summary }, { type: 'image', mimeType: 'image/png', data: Buffer.from(preview).toString('base64') }] };
}
