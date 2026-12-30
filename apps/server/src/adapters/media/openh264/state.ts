import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { openh264 } from '@sanaa/ffmpeg/openh264';
import { downloadFailure, downloadOpenH264 } from './download.js';

export function createOpenH264(root: string) {
  const directory = resolve(root, 'openh264');
  const disabled = join(directory, 'disabled');
  const library = join(directory, openh264.file);
  let failure: string | undefined;

  async function state(signal?: AbortSignal) {
    const [off, file] = await Promise.all([exists(disabled), libraryState(library, signal)]);
    const installed = file === 'verified';
    return { enabled: !off, installed, message: installed ? undefined : fileMessage(file) ?? failure };
  }

  async function selection(signal?: AbortSignal) {
    const current = await state(signal);
    return { state: current, path: current.enabled && current.installed ? library : undefined };
  }

  return {
    state, selection,
    async setEnabled(enabled: boolean) {
      if (enabled) await rm(disabled, { force: true, recursive: true });
      else await mkdir(disabled, { recursive: true });
    },
    async install(signal: AbortSignal) {
      const current = await state(signal);
      if (!current.enabled || current.installed) return;
      failure = await installLibrary({ directory, library, signal });
    },
  };
}

async function installLibrary({ directory, library, signal }: { directory: string; library: string; signal: AbortSignal }) {
  let staging: string | undefined;
  try {
    await mkdir(directory, { recursive: true });
    staging = await mkdtemp(join(directory, '.install-'));
    const candidate = join(staging, openh264.file);
    const downloadSignal = AbortSignal.any([signal, AbortSignal.timeout(240_000)]);
    await downloadOpenH264(candidate, staging, downloadSignal);
    signal.throwIfAborted();
    await rename(candidate, library);
  } catch (error) {
    signal.throwIfAborted();
    return downloadFailure(error);
  } finally {
    if (staging) await rm(staging, { force: true, recursive: true });
  }
}

async function libraryState(library: string, signal?: AbortSignal) {
  try {
    const info = await lstat(library).catch(missing);
    if (!info) return 'missing';
    if (!info.isFile()) return 'invalid';
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(library, { signal })) hash.update(chunk);
    return hash.digest('hex') === openh264.sha256 ? 'verified' : 'invalid';
  } catch {
    signal?.throwIfAborted();
    return 'unreadable';
  }
}

function fileMessage(file: Awaited<ReturnType<typeof libraryState>>) {
  if (file === 'invalid') return 'The Cisco OpenH264 binary did not match its pinned SHA-256.';
  if (file === 'unreadable') return 'Studio could not read the Cisco OpenH264 binary.';
}

async function exists(path: string) {
  // Treat an unreadable preference as off until Studio can read it again.
  return lstat(path).then(() => true, (error: NodeJS.ErrnoException) => error.code !== 'ENOENT');
}

function missing(error: NodeJS.ErrnoException) {
  if (error.code !== 'ENOENT') throw error;
}
