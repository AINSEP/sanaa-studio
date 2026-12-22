import type { DocumentEngine } from '@sanaa/craft/document';
import type { ActionContext, DocumentEngineActions } from '@sanaa/craft/document-tools';
import { checkSteps } from '@sanaa/craft/hygiene';
import { openCopy } from '@sanaa/craft/open-copy';
import { designHygiene, type DesignCraftEdit, type DesignCraftFormat, type DesignCraftInspect } from '../contracts.js';

export type DesignEngine = DocumentEngine<DesignCraftEdit, DesignCraftInspect, { assetId: string; text: string }, DesignCraftFormat>;

/** Page 1 at this many pixels per inch is about 800 pixels wide for a Letter page. */
const previewPpi = 96;

/** DesignCraft's page takes no commands, so its engine edits and pictures a copy of the open document. */
export function designEditorActions(engine: DesignEngine): DocumentEngineActions {
  const copy = openCopy(engine, { extension: 'designcraft', mime: 'application/x-craft-project' });
  const look = async (bytes: Uint8Array, context: ActionContext) => {
    const { text } = await copy.inspect(bytes, { assetId: '' }, context);
    const picture = await copy.run(bytes, {
      format: 'png', input: 'export', operation: 'design.export', request: { pages: [1], ppi: previewPpi },
    }, context);
    return { picture: picture.first, text: 'The picture is page 1. ' + text };
  };
  return {
    look,
    async edit({ bytes, steps }, context) {
      checkSteps(steps, designHygiene);
      const edited = await copy.run(bytes, { format: 'designcraft', input: 'run_command', operation: 'design.run_command', steps }, context);
      return { ...await look(edited.first, context), bytes: edited.first, output: edited.texts };
    },
  };
}
