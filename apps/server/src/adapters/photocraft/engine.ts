import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { Refusal } from '@sanaa/contracts';
import type { EngineStatus, ExportFormat } from '@sanaa/photocraft/contracts';
import { infoArgs, progressReader, runArgs, type Step } from './arguments.js';
import { runConfined, type Confinement } from './confined.js';
import { createDiscovery, type DiscoveryOptions } from './discovery.js';
import { checkOutput, extension, stageSource, type Size, type Source } from './files.js';
import { guardLimits, platformMemoryWatch } from './guards.js';
import { runHeadless, type HeadlessRequest } from './headless.js';
import { platformSandbox } from './sandbox.js';

type RunRequest = { source: Source; output: string; steps: readonly Step[]; format: ExportFormat; quality?: number; signal: AbortSignal; progress(value: number): void };
type InspectRequest = { source: Source; signal: AbortSignal };

const limits = { inspectMs: 15_000, runMs: 120_000, infoStdout: 1024 * 1024, runStdout: 1024 * 1024, inspecting: 2 };
const info = z.looseObject({ width: z.number().int().positive(), height: z.number().int().positive() });
const refusesInput = (stderr: string) => /^error:/m.test(stderr);

/** The OS sandbox, memory watch and budgets shared by every PhotoCraft launch on this computer. */
export function photocraftConfinement(options: { root: string; confinement?: Partial<Confinement> }): Confinement {
  return {
    sandbox: options.confinement?.sandbox ?? platformSandbox({ hidden: [options.root] }),
    memory: options.confinement?.memory ?? platformMemoryWatch(),
    limits: options.confinement?.limits ?? guardLimits(),
  };
}

/**
 * The native PhotoCraft engine: launches the separately installed, unmodified `photocraft-cli` with Sanaa-chosen
 * arguments and no shell. Every launch (`--version`, `run`, `info` and headless jobs) is confined the same way: the OS
 * sandbox, the memory watch, the disk budget over the folders it may write, and a timeout. Each run reads a private
 * copy of the Library file, writes exactly the requested output, and that output is checked in-process before the
 * module publishes it. Composition passes it to `photocraftModule`.
 */
export function createPhotocraftEngine(options: DiscoveryOptions & {
  /** Sanaa's work directory, emptied at every start; `inspect` copies its source there. */
  work: string;
  /** How every launch is confined; defaults to this platform's sandbox (hiding Sanaa's data folder), memory watch and budgets. */
  confinement?: Partial<Confinement>;
}) {
  const confinement = photocraftConfinement(options);
  const discovery = createDiscovery(options, confinement);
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
    run: async (request: RunRequest) => runEdit(await program(), request, confinement),
    runAny: async (request: HeadlessRequest) => runHeadless(await program(), request, confinement),
    inspect: (request: InspectRequest) => gate(request.signal, async () => {
      request.signal.throwIfAborted();
      return inspectImage({ command: await program(), work: options.work, request, confinement });
    }),
  };
}

/**
 * Stage the source beside the output, run every step in one confined launch, then check what the engine wrote. The
 * sandbox lets it read and write only the job's staging folder (its source copy, `tmp/` and the output); `tmp/` is
 * its working directory and TMPDIR, and the disk budget walks the whole staging folder.
 */
async function runEdit(command: string, request: RunRequest, confinement: Confinement): Promise<Size> {
  const staging = dirname(request.output);
  const source = join(staging, 'source.' + extension(request.source.mime));
  const temporary = join(staging, 'tmp');
  try {
    await stageSource(request.source, source);
    await mkdir(temporary, { mode: 0o700 });
    await runConfined({
      command, args: runArgs({ ...request, source }), signal: request.signal, timeout: limits.runMs, label: 'PhotoCraft',
      maxStdout: limits.runStdout, refuses: refusesInput, env: { TMPDIR: temporary }, cwd: temporary,
      output: progressReader(request.steps.length, request.progress),
      messages: {
        timeout: 'PhotoCraft took too long to finish this edit. Try a smaller image.',
        overflow: 'PhotoCraft printed more output than expected for this edit.',
        refused: 'PhotoCraft could not apply this edit. Check the image and the settings.',
      },
    }, { readable: [staging], writable: [staging] }, confinement);
    request.signal.throwIfAborted();
    return await checkOutput(request.output, request.format);
  } finally {
    await Promise.all([rm(source, { force: true }), rm(temporary, { recursive: true, force: true })]);
  }
}

/**
 * `inspect` has no job staging, so it reads its own private copy in a fresh folder under the work directory, is
 * confined to that folder, and removes it after.
 */
async function inspectImage(input: { command: string; work: string; request: InspectRequest; confinement: Confinement }): Promise<Size> {
  const { command, work, request, confinement } = input;
  const base = join(work, 'photocraft');
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(base, 'inspect-'));
  try {
    const source = join(directory, 'source.' + extension(request.source.mime));
    await stageSource(request.source, source);
    const output = await runConfined({
      command, args: infoArgs(source), signal: request.signal, timeout: limits.inspectMs, label: 'PhotoCraft',
      maxStdout: limits.infoStdout, refuses: refusesInput, env: { TMPDIR: directory }, cwd: directory,
      messages: {
        timeout: 'PhotoCraft took too long to read this image.',
        overflow: 'PhotoCraft described this image in more detail than Sanaa reads.',
        refused: 'PhotoCraft could not read this image. Choose a valid PNG, JPEG or WebP image.',
      },
    }, { readable: [directory], writable: [directory] }, confinement);
    const parsed = info.safeParse(parseJson(output));
    if (!parsed.success) throw new Error('PhotoCraft info did not report a size.');
    return { width: parsed.data.width, height: parsed.data.height };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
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
