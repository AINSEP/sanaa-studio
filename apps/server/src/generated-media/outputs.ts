import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { ChatProvider } from '@sanaa/chat';
import { outputFolder } from '@sanaa/chat-agent';
import type { Asset } from '@sanaa/contracts';
import { outputPaths } from './jini.js';

type Turn = Parameters<ChatProvider['run']>[0]['turn'];
const media = /\.(?:png|jpe?g|webp|gif|svg|avif|mp4|mov|webm|m4v|mp3|wav|flac|ogg|m4a|aac|aiff?)$/i;

export async function attachmentBlobs(turn: Turn, signal: AbortSignal) {
  const blobs = new Set<string>();
  for (const { path } of turn.attachments ?? []) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path, { signal })) hash.update(chunk);
    blobs.add(hash.digest('hex'));
  }
  return blobs;
}

/** The daemon reports completion but no output manifest. Only Studio's private thread folder belongs to this chat.
 * For an owner-chosen folder, look exclusively in the output subfolder assigned to this turn. */
export function snapshot(folder: string | undefined, turn: Turn) {
  if (!folder || !turn.fullAccess?.fileWrite) return;
  const prefix = turn.workingDirectory ? outputFolder(turn.id) : undefined;
  const paths = () => outputPaths(folder, prefix).filter(path => media.test(path));
  try {
    const before = new Set(paths());
    return () => paths().filter(path => !before.has(path));
  } catch (error) {
    // Without a complete baseline no file can be attributed to this turn.
    return () => { throw error; };
  }
}

export async function receipt({ outputs, save, saved, signal }: {
  outputs?: () => string[]; save(path: string): Promise<Asset | undefined>; saved: Map<string, Promise<Asset>>; signal: AbortSignal;
}) {
  let failed = false;
  try {
    for (const path of outputs?.() ?? []) {
      signal.throwIfAborted();
      try { await save(path); }
      catch { failed = true; }
    }
  } catch { failed = true; }
  signal.throwIfAborted();
  const assets = await Promise.allSettled(saved.values());
  const names = assets.flatMap(item => item.status === 'fulfilled' ? [item.value.name] : []);
  const note = names.length ? 'Saved to the Library: ' + names.join(', ') + '.' : '';
  const warning = failed ? 'Studio could not save some generated media to the Library. Check the chat folder.' : '';
  return [note, warning].filter(Boolean).join(' ');
}

