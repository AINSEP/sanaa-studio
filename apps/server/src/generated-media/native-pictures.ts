import { randomUUID } from 'node:crypto';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pictureStore } from '@sanaa/chat-agent';
import type { ChatProvider } from '@sanaa/chat';
import { id, type Asset } from '@sanaa/contracts';

type Run = Parameters<ChatProvider['run']>[0];

async function entries(folder: string) {
  try {
    if (await realpath(folder) !== folder) return;
    return await readdir(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    return;
  }
}

/** The CLI names a new folder after its own session. On resume, exclude every name present before launch. */
export async function pictureBaseline({ turn }: Run, workspace: string, native?: string) {
  if (turn.provider !== 'codex' || !turn.fullAccess?.web || !turn.fullAccess.fileWrite) return;
  const store = pictureStore(join(workspace, 'agent-state'));
  const roots = [store];
  if (turn.personal) roots.push(native ?? join(homedir(), '.codex', 'generated_images'));
  const read = await Promise.all(roots.map(root => baseline(root, turn.session)));
  return async (session?: string) => {
    for (const scan of read) {
      const result = await scan?.(session);
      if (result?.paths.length) return result;
    }
    return;
  };
}

async function baseline(root: string, previous?: string) {
  if (previous && !id.safeParse(previous).success) return;
  const before = await entries(previous ? join(root, previous) : root);
  if (!before) return;
  const existing = new Set(before);
  const start = Date.now();
  return async (session: string | undefined) => {
    if (!session || !id.safeParse(session).success) return;
    if (previous ? session !== previous : existing.has(session)) return;
    const folder = join(root, session);
    const names = await entries(folder);
    const paths = names?.filter(name => /^(?:ig_|exec-)[a-z0-9_-]+\.png$/i.test(name) && !existing.has(name));
    return { folder, paths: paths ?? [], start };
  };
}

export async function attachPictures(run: Run, pictures: { folder: string; paths: string[]; start: number },
  save: (path: string) => Promise<Asset | undefined>) {
  const attached = new Set<string>();
  for (const path of pictures.paths) {
    run.signal.throwIfAborted();
    const file = await lstat(join(pictures.folder, path)).catch(() => undefined);
    if (!file?.isFile() || file.nlink !== 1 || file.birthtimeMs < pictures.start) continue;
    const asset = await save(path).catch(() => undefined);
    if (!asset || attached.has(asset.id)) continue;
    attached.add(asset.id);
    const call = randomUUID();
    run.emit({ kind: 'tool_use', name: 'asset.save_generated', id: call, input: null });
    run.emit({ kind: 'tool_result', toolUseId: call, content: asset.name, isError: false,
      media: [{ type: 'image', mimeType: asset.mime, url: '/api/assets/' + asset.id }] });
  }
}
