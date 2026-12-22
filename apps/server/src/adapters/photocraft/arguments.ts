import { isAbsolute } from 'node:path';
import type { ExportFormat, TypedStepId } from '@sanaa/photocraft/contracts';

/** One allow-listed command with parameters the module already validated. */
export type Step = { command: TypedStepId; params: Readonly<Record<string, unknown>> };

const cliFormats: Readonly<Record<ExportFormat, string>> = { png: 'png', jpeg: 'jpg', webp: 'webp' };
/** A partial stdout line longer than this is not a command result; it is dropped. */
const maxLine = 65_536;

/**
 * The exact `photocraft-cli run` arguments for one edit: absolute paths only, one `--cmd`/`--params` pair per step, an
 * explicit `--format`, `--quality` only for lossy formats, and always `--no-gpu`. Sanaa never passes `--in-place` or
 * `--approve-high-memory`.
 */
export function runArgs(input: { source: string; output: string; steps: readonly Step[]; format: ExportFormat; quality?: number }) {
  if (!isAbsolute(input.source) || !isAbsolute(input.output)) throw new Error('PhotoCraft paths must be absolute.');
  const quality = input.quality !== undefined && input.format !== 'png' ? ['--quality', String(input.quality)] : [];
  return [
    'run', input.source, ...input.steps.flatMap(step => ['--cmd', step.command, '--params', JSON.stringify(step.params)]),
    '--out', input.output, '--format', cliFormats[input.format], ...quality, '--no-gpu',
  ];
}

/** `photocraft-cli info --compact <file>`; the path must be absolute so it can never read as a flag. */
export function infoArgs(source: string) {
  if (!isAbsolute(source)) throw new Error('PhotoCraft paths must be absolute.');
  return ['info', '--compact', source];
}

/**
 * Turns `run` stdout into progress. Each completed command prints one JSON line with a string `command`; progress is
 * completed / (steps + 1), so it stays below 1 until the job has saved its result. Lines may arrive split across
 * chunks; anything that is not such an object is ignored.
 */
export function progressReader(steps: number, progress: (value: number) => void) {
  let partial = '';
  let completed = 0;
  return (chunk: string) => {
    const lines = (partial + chunk).split('\n');
    partial = lines.pop() ?? '';
    if (partial.length > maxLine) partial = '';
    for (const line of lines) {
      if (completed >= steps || !isCommandLine(line)) continue;
      completed += 1;
      progress(completed / (steps + 1));
    }
  };
}

function isCommandLine(line: string) {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'object' && value !== null && typeof (value as { command?: unknown }).command === 'string';
  } catch {
    return false;
  }
}
