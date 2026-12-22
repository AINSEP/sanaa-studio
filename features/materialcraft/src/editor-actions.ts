import type { EditorDocument } from '@sanaa/contracts';
import type { DocumentEngine } from '@sanaa/craft/document';
import type { ActionContext, DocumentEngineActions } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import { checkSteps } from '@sanaa/craft/hygiene';
import { openCopy } from '@sanaa/craft/open-copy';
import { materialHygiene, type MaterialEdit, type MaterialInspect } from '../contracts.js';

export type MaterialEngine = DocumentEngine<MaterialEdit, MaterialInspect, { text: string }>;

const mime = 'application/x-craft-project' as const;
const operation = 'material.run_command';
/** The engine keeps a package's format by the name it is staged under. */
const copyOf = (engine: MaterialEngine, extension: 'mcraft' | 'sbs') => openCopy(engine, { extension, mime });

/** MaterialCraft's page takes no commands, so its engine edits and pictures a copy of the active package. */
export function materialEditorActions(engine: MaterialEngine): DocumentEngineActions {
  const copy = copyOf(engine, 'mcraft');
  const look = async (bytes: Uint8Array, context: ActionContext) => {
    const { text } = await copy.inspect(bytes, {}, context);
    const picture = await copy.run(bytes, { format: 'png', input: { kind: 'preview' }, operation: 'material.export' }, context);
    return { picture: picture.first, text };
  };
  return {
    look,
    async edit({ bytes, steps }, context) {
      checkSteps(steps, materialHygiene);
      const edited = await copy.run(bytes, { format: 'mcraft', input: { kind: 'edit', steps: [...steps] }, operation, steps }, context);
      return { ...await look(edited.first, context), bytes: edited.first, output: edited.texts };
    },
  };
}

/** The editor's Save turns an .sbs package into a ZIP the Library does not take, so it is opened as .mcraft instead. */
export async function mcraftFromSbs(engine: MaterialEngine, document: EditorDocument, context: ActionContext): Promise<EditorDocument> {
  if (!document.name.endsWith('.sbs')) return document;
  const converted = await copyOf(engine, 'sbs').run(document.bytes, { format: 'mcraft', input: { kind: 'edit', steps: [] }, operation }, context);
  return { name: stem(document.name) + '.mcraft', bytes: converted.first };
}
