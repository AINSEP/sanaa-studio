import type { DocumentEngine } from '@sanaa/craft/document';
import type { ActionContext, DocumentEngineActions } from '@sanaa/craft/document-tools';
import { checkSteps } from '@sanaa/craft/hygiene';
import { openCopy } from '@sanaa/craft/open-copy';
import { textureHygiene, type TextureEdit, type TextureFormat } from '../contracts.js';

export type TextureEngine = DocumentEngine<TextureEdit, Record<string, never>, string, TextureFormat>;

const operation = 'texture.run_command';

/** TextureCraft's page takes no commands, so its engine edits and renders a copy of the open project. */
export function textureEditorActions(engine: TextureEngine): DocumentEngineActions {
  const copy = openCopy(engine, { extension: 'tcraft', mime: 'application/x-craft-project' });
  const look = async (bytes: Uint8Array, context: ActionContext) => {
    const text = await copy.inspect(bytes, {}, context);
    const picture = await copy.run(bytes, { format: 'png', input: { preview: true }, operation: 'texture.export' }, context);
    return { picture: picture.first, text };
  };
  return {
    look,
    async edit({ bytes, steps }, context) {
      checkSteps(steps, textureHygiene);
      const edited = await copy.run(bytes, { format: 'tcraft', input: {}, operation, steps }, context);
      return { ...await look(edited.first, context), bytes: edited.first, output: edited.texts };
    },
  };
}
