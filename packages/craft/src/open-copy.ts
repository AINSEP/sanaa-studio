import { mediaKindOf, Refusal, type ModuleAsset } from '@sanaa/contracts';
import type { DocumentEngine, DocumentPlan } from './document.js';
import type { ActionContext } from './document-tools.js';
import type { CraftStep } from './ports.js';

/*
 * For an editor whose page takes no commands: the module's engine works on a copy of the document open in it. The engine
 * takes files, so the bytes from the editor are staged as one for each run, then removed.
 */

/** The file the editor's own save is, as the engine takes it. */
export type CopyType = { extension: string; mime: ModuleAsset['mime'] };
export type CopyRun<Input, Format> = {
  format: Format; input: Input; operation: string;
  steps?: readonly CraftStep[]; request?: Readonly<Record<string, unknown>>;
};
type Engine<Input, Inspect, Inspection, Format extends string> = Pick<DocumentEngine<Input, Inspect, Inspection, Format>, 'edit' | 'inspect'>;
type Open = { directory: string; source: ModuleAsset };

const placeholder = '00000000-0000-4000-8000-000000000001';

export function openCopy<Input, Inspect, Inspection, Format extends string>(engine: Engine<Input, Inspect, Inspection, Format>, type: CopyType) {
  async function staged<T>(bytes: Uint8Array, { files, services }: ActionContext, withSource: (open: Open) => Promise<T>) {
    const staging = await services.staging();
    try {
      const name = 'document.' + type.extension;
      const path = staging.directory + '/' + name;
      await files.write(path, bytes);
      const source: ModuleAsset = { assetId: placeholder, name, path, mime: type.mime, kind: mediaKindOf(type.mime), probe: {} };
      return await withSource({ directory: staging.directory, source });
    } finally {
      await staging.dispose();
    }
  }
  return {
    inspect: (bytes: Uint8Array, input: Inspect, context: ActionContext) => staged(bytes, context, ({ directory, source }) =>
      engine.inspect({ directory, sources: [source], input, signal: context.signal })),
    /** One engine run on the copy: the files it wrote, as bytes, and what its commands answered. */
    run: (bytes: Uint8Array, run: CopyRun<Input, Format>, context: ActionContext) => staged(bytes, context, async ({ directory, source }) => {
      const { steps = [], request = {}, ...wanted } = run;
      const plan: DocumentPlan<Input, Format> = { ...wanted, id: placeholder, assetId: placeholder, suffix: 'document', steps: [...steps], request };
      const readLinked = async (): Promise<never> => { throw new Refusal('invalid_input', 'An open document cannot use Library files.'); };
      const result = await engine.edit({ directory, sources: [source], plan, signal: context.signal, progress: () => undefined, readLinked });
      const written = await Promise.all(result.files.map(async file => ({ key: file.key, bytes: await context.files.read(file.path) })));
      const [first] = written;
      if (!first) throw new Error('The engine saved nothing.');
      return { first: first.bytes, files: written, texts: result.texts ?? [] };
    }),
  };
}
