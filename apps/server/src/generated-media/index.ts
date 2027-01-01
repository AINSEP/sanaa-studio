import { attachPictures, pictureBaseline } from './native-pictures.js';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { conversationDirectory } from '@sanaa/chat-agent';
import type { ChatProvider } from '@sanaa/chat';
import { defineTool, id, Refusal, type Asset } from '@sanaa/contracts';
import { z } from 'zod';
import type { ChatMedia } from '../composition/bridges/chat-files.js';
import { attachmentBlobs, receipt, snapshot } from './outputs.js';
import { allowedContentTypes, generatedName, localResult, providerBytes, type Render } from './jini.js';

type Grant = { picture?: boolean; inputs: Set<string>; saved: Map<string, Promise<Asset>>; folder?: string; tool: string; runId: string; runSignal: AbortSignal };
/** Configured providers resolve only completed results belonging to this exact turn. No generation or spend. */
export type MediaResults = (request: Pick<Grant, 'runId' | 'runSignal'> & { resultId: string; signal?: AbortSignal }) =>
  Promise<(Render & { tool: string }) | undefined>;
const source = z.strictObject({ path: z.string().min(1).max(4096).regex(/^[^:?/#\\\0\r\n][^:?#\0\r\n]*$/).optional(), resultId: id.optional() })
  .refine(input => Boolean(input.path) !== Boolean(input.resultId));
const refused = () => new Refusal('invalid_input', 'Choose media generated in this chat or a completed provider result.');

export function generatedMedia(root: string, results?: MediaResults, nativePictures?: string) {
  // The signal belongs to one authenticated invocation of the provider, even if a run ID is reused.
  const grants = new WeakMap<AbortSignal, Grant>();
  function wrap(provider: ChatProvider, media: () => ChatMedia): ChatProvider {
    return { inventory: provider.inventory.bind(provider), agents: provider.agents?.bind(provider),
      sessionScope: provider.sessionScope?.bind(provider), async run(input) {
      const { turn, signal } = input;
      if (turn.provider === 'local') return provider.run(input);
      const folder = turn.fullAccess ? await chatFolder(root, turn.workingDirectory, turn.conversationId).catch(() => undefined) : undefined;
      const inputs = await attachmentBlobs(turn, signal).catch(() => undefined);
      const baseline = inputs && await pictureBaseline(input, root, nativePictures);
      const outputs = inputs && snapshot(folder, turn);
      const grant: Grant = { inputs: inputs ?? new Set(), saved: new Map(), folder, tool: turn.provider, runId: turn.id, runSignal: signal };
      grants.set(signal, grant);
      try {
        const result = await provider.run(input);
        const pictures = await baseline?.(result.session);
        if (pictures) await attachPictures(input, pictures, path => save({ media: media(), input: source.parse({ path }),
          signal, grant: { ...grant, folder: pictures.folder, picture: true }, automatic: true }));
        const note = await receipt({ outputs, signal, saved: grant.saved,
          save: async path => save({ media: media(), input: source.parse({ path }), signal, grant, automatic: true }) });
        if (note) input.emit({ kind: 'text', text: '\n\n' + note });
        return result;
      } finally { grants.delete(signal); }
    } };
  }
  function bind(media: ChatMedia) {
    return { tools: [defineTool({
      id: 'asset.save_generated', risk: 'write', input: source, example: { path: 'output/art.png' },
      keywords: ['generated media', 'save image', 'file output'],
      description: 'Save generated media in the Library.\nUse when: Filing a finished image, sound or video from this chat.\nDon\'t use when: Importing an owner upload (use asset.import).\nArguments: Either path relative to the current chat folder with full CLI access, or resultId (UUID) from a configured media provider for this run. Never send URLs or credentials.\nReturns: The saved asset.\nSide effects: Creates a Library item.\nFails when: The source is unavailable, outside the folder, too large or unsupported.\nExample requests: "save the generated picture".',
      run: (input, context) => save({ media, input, signal: context.signal, grant: context.chatSignal && grants.get(context.chatSignal), results }),
    })] };
  }
  return { wrap, bind };
}

async function chatFolder(root: string, chosen?: string, conversationId?: string) {
  if (chosen) return realpath(chosen);
  // The native runner creates this folder. A link in its place must never grant a different root.
  return join(await realpath(root), 'agent-state', conversationDirectory(conversationId));
}

async function* buffers(chunks: AsyncIterable<Uint8Array>) {
  for await (const chunk of chunks) yield Buffer.from(chunk);
}

type Request = { automatic?: boolean; media: ChatMedia; input: z.output<typeof source>; signal?: AbortSignal; grant?: Grant; results?: MediaResults };

class AttachmentCopy extends Error {}

async function accept(files: ChatMedia['files'], grant: Grant, { bytes, declaredBytes }: { bytes: Buffer | AsyncIterable<Buffer>; declaredBytes?: number }) {
  const { uploadId } = await files.stage(bytes, { declaredBytes });
  try {
    return await files.accept(uploadId, grant.picture ? new Set(['image/png']) : allowedContentTypes, blob => {
      // Check the digest of the staged bytes before the Library keeps a permanent copy.
      if (grant.inputs.has(blob)) throw new AttachmentCopy();
    });
  }
  finally { await files.release(uploadId); }
}

async function intake({ media: { files }, input, signal, grant, results }: Request) {
  if (!grant) throw refused();
  if (input.path && grant.folder) {
    const file = await localResult({ rootPath: grant.folder, relativePath: input.path, signal }, ({ length, chunks }) => accept(files, grant, { bytes: buffers(chunks), declaredBytes: length }));
    return { file, tool: grant.tool };
  }
  if (!input.resultId || !results) throw refused();
  const render = await results({ resultId: input.resultId, runId: grant.runId, runSignal: grant.runSignal, signal });
  if (!render || !/^[a-z][a-z0-9._-]{0,63}$/.test(render.tool)) throw refused();
  return { file: await accept(files, grant, { bytes: await providerBytes(render, signal) }), tool: render.tool };
}

async function save(request: Request) {
  // Neither a source location nor a provider error belongs in a stored item or diagnostic.
  const result = await intake(request).catch(error => {
    if (request.automatic && error instanceof AttachmentCopy) return;
    throw refused();
  });
  if (!result) return;
  const { file, tool } = result;
  request.signal?.throwIfAborted();
  // Key on the bytes accepted by intake. Retries can name the same file differently or race its first write.
  const saved = request.grant!.saved;
  const existing = saved.get(file.blob);
  if (existing) return existing;
  const pending = request.media.library.service.derived({ ...file, id: randomUUID(), name: generatedName(file.mime),
    provenance: { sourceIds: [], operation: 'ai.generated', params: { tool } } });
  saved.set(file.blob, pending);
  try { return await pending; }
  catch (error) { saved.delete(file.blob); throw error; }
}
