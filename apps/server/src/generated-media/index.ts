import { randomUUID } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { threadDirectory } from '@sanaa/chat-agent';
import type { ChatProvider } from '@sanaa/chat';
import { defineTool, mediaKindOf, Refusal, type Invocation } from '@sanaa/contracts';
import { z } from 'zod';
import type { ChatMedia } from '../composition/bridges/chat-files.js';
import { generatedName, localResult } from './jini.js';

type Grant = { folder: string; tool: string };
const source = z.strictObject({ path: z.string().min(1).max(4096).regex(/^[^:?/#\\\0\r\n][^:?#\0\r\n]*$/) });
const refused = () => new Refusal('invalid_input', 'Choose a generated media file inside this active chat folder.');

export function generatedMedia(root: string) {
  // The signal belongs to one authenticated invocation of the provider, even if a run ID is reused.
  const grants = new WeakMap<AbortSignal, Grant>();
  function wrap(provider: ChatProvider): ChatProvider {
    return { inventory: provider.inventory.bind(provider), agents: provider.agents?.bind(provider),
      sessionScope: provider.sessionScope?.bind(provider), async run(input) {
      const { turn, signal } = input;
      if (turn.fullAccess && turn.provider !== 'local') {
        const folder = await chatFolder(root, turn.workingDirectory).catch(() => undefined);
        if (folder) grants.set(signal, { folder, tool: turn.provider });
      }
      try { return await provider.run(input); }
      finally { grants.delete(signal); }
    } };
  }
  function bind(media: ChatMedia) {
    return { tools: [defineTool({
      id: 'asset.save_generated', risk: 'write', input: source, example: { path: 'output/art.png' },
      keywords: ['generated media', 'save image', 'file output'],
      description: 'Save generated media in the Library.\nUse when: Filing a finished image, sound or video from this chat.\nDon\'t use when: Importing an owner upload (use asset.import).\nArguments: path relative to the current chat folder. Never send URLs or credentials.\nReturns: The saved asset.\nSide effects: Creates a Library item.\nFails when: The source is unavailable, outside the folder, too large or unsupported.\nExample requests: "save the generated picture".',
      run: (input, context) => save(media, input, context, context.chatSignal && grants.get(context.chatSignal)),
    })] };
  }
  return { wrap, bind };
}

async function chatFolder(root: string, chosen?: string) {
  if (chosen) return realpath(chosen);
  const folder = join(root, 'agent-state', threadDirectory);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  return realpath(folder);
}

async function* buffers(chunks: AsyncIterable<Uint8Array>) {
  for await (const chunk of chunks) yield Buffer.from(chunk);
}

async function save({ files, library }: ChatMedia, input: z.output<typeof source>, { signal }: Invocation, grant?: Grant) {
  if (!grant) throw refused();
  // Neither a source location nor a provider error belongs in a stored item or diagnostic.
  const file = await localResult(grant.folder, input.path, signal, async ({ length, chunks }) => {
    const { uploadId } = await files.stage(buffers(chunks), { declaredBytes: length });
    try { return await files.accept(uploadId); }
    finally { await files.release(uploadId); }
  }).catch(() => { throw refused(); });
  if (!['image', 'vector', 'audio', 'video'].includes(mediaKindOf(file.mime))) throw refused();
  signal?.throwIfAborted();
  return library.service.derived({ ...file, id: randomUUID(), name: generatedName(file.mime),
    provenance: { sourceIds: [], operation: 'ai.generated', params: { tool: grant.tool } } });
}
