import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { CraftStep } from '@sanaa/craft/ports';
import type { EditedDocument } from '@sanaa/photocraft/contracts';
import { runConfined, type Confinement } from '../craft/confined.js';
import { infoArgs } from './arguments.js';

/** The files a live document passes through: a checked Library file, or one in a job's private staging folder. */
export const documentFiles = {
  read: (path: string): Promise<Uint8Array> => readFile(path),
  write: (path: string, bytes: Uint8Array) => writeFile(path, bytes, { mode: 0o600 }),
};
export type DocumentRequest = { bytes: Uint8Array; steps: readonly CraftStep[]; signal: AbortSignal };
type Input = { command: string; work: string; request: DocumentRequest; confinement: Confinement };
type Launch = (args: string[]) => Promise<string>;

/** The longest side of the picture the model is shown. */
const previewEdge = 1568;
const limits = { ms: 120_000, stdout: 4 * 1024 * 1024 };
const layer = z.looseObject({ id: z.number(), name: z.string(), kind: z.string(), visible: z.boolean(), opacity: z.number(), selected: z.boolean() });
const info = z.looseObject({ width: z.number().int().positive(), height: z.number().int().positive(), layers: z.array(layer) });

/**
 * Edit a layered PSD in a private folder that is removed afterwards: apply the steps and save a PSD (layers kept), list
 * its layers, then render a PNG no larger than the model needs. Each launch is confined to that folder.
 */
export async function editDocument(input: Input): Promise<EditedDocument> {
  const base = join(input.work, 'photocraft');
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(base, 'document-'));
  try { return await inFolder(input, directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

async function inFolder({ command, request, confinement }: Input, directory: string): Promise<EditedDocument> {
  const launch: Launch = args => runConfined({
    command, args, signal: request.signal, timeout: limits.ms, label: 'PhotoCraft', maxStdout: limits.stdout,
    refuses: stderr => /^error:/m.test(stderr), env: { TMPDIR: directory }, cwd: directory,
    messages: {
      timeout: 'PhotoCraft took too long to finish this edit.',
      overflow: 'PhotoCraft printed more output than expected for this edit.',
      refused: 'PhotoCraft could not apply this edit. Check the commands, their parameters and the layer names.',
    },
  }, { staging: directory, readable: [directory], writable: [directory] }, confinement);
  const source = join(directory, 'source.psd');
  await writeFile(source, request.bytes, { mode: 0o600 });
  const result = request.steps.length ? await apply(launch, { source, directory, steps: request.steps }) : source;
  const { width, height, layers } = info.parse(JSON.parse(await launch(infoArgs(result))));
  const preview = join(directory, 'preview.png');
  await launch(['run', result, ...resize(width, height), '--out', preview, '--format', 'png', '--no-gpu']);
  return {
    bytes: await readFile(result), preview: await readFile(preview), width, height,
    layers: layers.map(({ id, name, kind, visible, opacity, selected }) => ({ id, name, kind, visible, opacity, selected })),
  };
}

async function apply(launch: Launch, { source, directory, steps }: { source: string; directory: string; steps: readonly CraftStep[] }) {
  const output = join(directory, 'result.psd');
  await launch(['run', source, ...steps.flatMap(step => ['--cmd', step.command, '--params', JSON.stringify(step.params)]), '--out', output, '--format', 'psd', '--no-gpu']);
  return output;
}

function resize(width: number, height: number) {
  const scale = previewEdge / Math.max(width, height);
  if (scale >= 1) return [];
  const size = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  return ['--cmd', 'image.imageSize', '--params', JSON.stringify(size)];
}
