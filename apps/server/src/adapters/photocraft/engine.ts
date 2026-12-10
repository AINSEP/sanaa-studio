import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { Refusal } from '@sanaa/contracts';
import { maxPixels, maxSide, type EngineStatus, type ExportFormat } from '@sanaa/photocraft/contracts';
import { runProgram } from '../process.js';
import { infoArgs, progressReader, runArgs, type Step } from './arguments.js';
import { createDiscovery, type DiscoveryOptions } from './discovery.js';
import { readImageHeader, type ImageHeader } from './image-header.js';

type Source = { path: string; mime: string };
type Size = { width: number; height: number };
type RunRequest = { source: Source; output: string; steps: readonly Step[]; format: ExportFormat; quality?: number; signal: AbortSignal; progress(value: number): void };
type InspectRequest = { source: Source; signal: AbortSignal };

const limits = { inspectMs: 15_000, runMs: 120_000, infoStdout: 1024 * 1024, runStdout: 1024 * 1024, outputBytes: 256 * 1024 * 1024, inspecting: 2 };
/** The closed list of source types the engine reads, with the extension each staged copy gets. */
const sourceTypes: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const info = z.looseObject({ width: z.number().int().positive(), height: z.number().int().positive() });
const refusesInput = (stderr: string) => /^error:/m.test(stderr);

/**
 * The native PhotoCraft engine: launches the separately installed, unmodified `photocraft-cli` with Sanaa-chosen
 * arguments and no shell. Each run reads a private copy of the Library file, writes exactly the requested output, and
 * that output is checked in-process before the module publishes it. Composition passes it to `photocraftModule`.
 */
export function createPhotocraftEngine(options: DiscoveryOptions & {
  /** Sanaa's work directory, emptied at every start; `inspect` copies its source there. */
  work: string;
}) {
  const discovery = createDiscovery(options);
  const gate = limiter(limits.inspecting);
  const program = async () => {
    const outcome = await discovery.verify();
    if ('message' in outcome) throw new Refusal('unavailable', outcome.message);
    return outcome.command;
  };
  return {
    presence: discovery.present,
    async status(_signal: AbortSignal): Promise<EngineStatus> {
      const outcome = await discovery.verify();
      return 'message' in outcome ? { ready: false, message: outcome.message } : outcome.status;
    },
    run: async (request: RunRequest) => runEdit(await program(), request),
    inspect: (request: InspectRequest) => gate(request.signal, async () => {
      request.signal.throwIfAborted();
      return inspectImage({ command: await program(), work: options.work, request });
    }),
  };
}

/** Stage the source beside the output, run every step in one launch, then check what the engine wrote. */
async function runEdit(command: string, request: RunRequest): Promise<Size> {
  const staging = dirname(request.output);
  const source = join(staging, 'source.' + extension(request.source.mime));
  const temporary = join(staging, 'tmp');
  try {
    await stageSource(request.source, source);
    await mkdir(temporary, { mode: 0o700 });
    await runProgram({
      command, args: runArgs({ ...request, source }), signal: request.signal, timeout: limits.runMs, label: 'PhotoCraft',
      maxStdout: limits.runStdout, refuses: refusesInput, env: { TMPDIR: temporary }, output: progressReader(request.steps.length, request.progress),
      messages: {
        timeout: 'PhotoCraft took too long to finish this edit. Try a smaller image.',
        overflow: 'PhotoCraft printed more output than expected for this edit.',
        refused: 'PhotoCraft could not apply this edit. Check the image and the settings.',
      },
    });
    request.signal.throwIfAborted();
    return await checkOutput(request.output, request.format);
  } finally {
    await Promise.all([rm(source, { force: true }), rm(temporary, { recursive: true, force: true })]);
  }
}

/** `inspect` has no job staging, so it reads its own private copy under the work directory and removes it after. */
async function inspectImage({ command, work, request }: { command: string; work: string; request: InspectRequest }): Promise<Size> {
  const base = join(work, 'photocraft');
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(base, 'inspect-'));
  try {
    const source = join(directory, 'source.' + extension(request.source.mime));
    await stageSource(request.source, source);
    const output = await runProgram({
      command, args: infoArgs(source), signal: request.signal, timeout: limits.inspectMs, label: 'PhotoCraft',
      maxStdout: limits.infoStdout, refuses: refusesInput, env: { TMPDIR: directory },
      messages: {
        timeout: 'PhotoCraft took too long to read this image.',
        overflow: 'PhotoCraft described this image in more detail than Sanaa reads.',
        refused: 'PhotoCraft could not read this image. Choose a valid PNG, JPEG or WebP image.',
      },
    });
    const parsed = info.safeParse(parseJson(output));
    if (!parsed.success) throw new Error('PhotoCraft info did not report a size.');
    return { width: parsed.data.width, height: parsed.data.height };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function extension(mime: string) {
  const value = sourceTypes[mime];
  if (!value) throw new Refusal('invalid_input', 'PhotoCraft edits PNG, JPEG and WebP images only.');
  return value;
}

/** Copy the Library file (a clone where the file system supports it) and check its header before the engine sees it. */
async function stageSource(source: Source, target: string) {
  await copyFile(source.path, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
  const header = await readImageHeader(target);
  if (!header || sourceTypes['image/' + header.format] !== extension(source.mime)) throw new Refusal('invalid_input', 'This image file does not match its type. Import it again.');
  if (header.width * header.height > maxPixels) throw new Refusal('invalid_input', 'This image is larger than 32 megapixels, which PhotoCraft edits do not support.');
}

/** The engine's output must be a regular, non-empty file in the requested format, within the size limits. */
async function checkOutput(path: string, format: ExportFormat): Promise<Size> {
  const file = await lstat(path);
  if (!file.isFile() || file.size === 0) throw new Error('PhotoCraft did not write a regular image file.');
  if (file.size > limits.outputBytes) throw new Refusal('invalid_input', 'The edited image is larger than 256 MB.');
  const header = await readImageHeader(path);
  if (header?.format !== format) throw new Error('PhotoCraft wrote ' + (header?.format ?? 'unknown') + ' bytes for a ' + format + ' export.');
  return withinLimits(header);
}

function withinLimits({ width, height }: ImageHeader): Size {
  if (width > maxSide || height > maxSide || width * height > maxPixels) {
    throw new Refusal('invalid_input', 'The edited image is larger than 8192 pixels a side or 32 megapixels.');
  }
  return { width, height };
}

function parseJson(text: string): unknown {
  try { return JSON.parse(text); }
  catch { return undefined; }
}

/**
 * Run at most `size` tasks at once; the rest wait in order. A waiter whose signal aborts leaves the queue and rejects
 * with the signal's reason without ever holding a slot.
 */
function limiter(size: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  const slot = (signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    const leave = () => {
      waiting.splice(waiting.indexOf(enter), 1);
      reject(signal.reason);
    };
    const enter = () => {
      signal.removeEventListener('abort', leave);
      resolve();
    };
    waiting.push(enter);
    signal.addEventListener('abort', leave, { once: true });
  });
  return async <T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> => {
    signal.throwIfAborted();
    if (active >= size) await slot(signal);
    else active += 1;
    try { return await task(); }
    finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}
