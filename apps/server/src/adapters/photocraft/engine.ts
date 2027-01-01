import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { limiter, runStagedCli } from '../craft/cli.js';
import { z } from 'zod';
import type { ExportFormat } from '@sanaa/photocraft/contracts';
import { infoArgs, progressReader, runArgs, type Step } from './arguments.js';
import { runConfined, type Confinement } from '../craft/confined.js';
import type { CraftRelease } from '@sanaa/contracts';
import { createCraftEngine, type EngineOptions } from '../craft/engine.js';
import { photoDiscovery, photoBudgetMessages } from './program.js';
import { checkOutput, photoSource, type Size, type Source } from './files.js';
import { runHeadless, type HeadlessRequest } from './headless.js';
import { jobTime } from '../craft/headless.js';
import { documentFiles } from '../craft/files.js';
import { stageSource, validateOutput } from '../craft/document.js';
import { editDocument, type DocumentRequest } from './document.js';

type RunRequest = { source: Source; output: string; steps: readonly Step[]; format: ExportFormat; quality?: number; signal: AbortSignal; progress(value: number): void };
type InspectRequest = { source: Source; signal: AbortSignal };

const limits = { inspectMs: 15_000, infoStdout: 1024 * 1024, runStdout: 1024 * 1024, inspecting: 2 };
const info = z.looseObject({ width: z.number().int().positive(), height: z.number().int().positive() });
const refusesInput = (stderr: string) => /^error:/m.test(stderr);

/**
 * The native PhotoCraft engine: launches the separately installed, unmodified `photocraft-cli` with Sanaa-chosen
 * arguments and no shell. Every launch (`--version`, `run`, `info` and headless jobs) is confined the same way: the OS
 * sandbox, the memory watch, the disk budget over the folders it may write, and a timeout. Each run reads a private
 * copy of the Library file, writes exactly the requested output, and that output is checked in-process before the
 * module publishes it. Composition passes it to `photocraftModule`.
 */
export function createPhotocraftEngine(options: EngineOptions & { work: string; release: CraftRelease }) {
  const gate = limiter(limits.inspecting);
  return createCraftEngine({ ...options, confinement: { messages: photoBudgetMessages, ...options.confinement } }, photoDiscovery(options.release), launch => ({
    async run(request: RunRequest) {
      const { command, confinement } = await launch();
      return runEdit(command, request, confinement);
    },
    runAny: (request: HeadlessRequest) => runHeadless(launch, options.release, request),
    files: documentFiles,
    async document(request: DocumentRequest) {
      const { command, confinement } = await launch();
      return editDocument({ command, work: options.work, request, confinement });
    },
    inspect: (request: InspectRequest) => gate(request.signal, async () => {
      request.signal.throwIfAborted();
      return inspectImage({ ...await launch(), work: options.work, request });
    }),
  }));
}

/**
 * Stage the source beside the output, run every step in one confined launch, then check what the engine wrote. The
 * sandbox lets it read and write only the job's staging folder (its source copy, `tmp/` and the output); `tmp/` is
 * its working directory and TMPDIR, and the disk budget walks the whole staging folder.
 */
function runEdit(command: string, request: RunRequest, confinement: Confinement): Promise<Size> {
  const { source, name } = photoSource(request.source);
  return runStagedCli({
    output: request.output, sourceName: name, confinement,
    stage: path => stageSource({ source, path }),
    request: source => ({
      command, args: runArgs({ ...request, source }), signal: request.signal, timeout: jobTime(request.steps.length), label: 'PhotoCraft',
      maxStdout: limits.runStdout, refuses: refusesInput, output: progressReader(request.steps.length, request.progress),
      messages: {
        timeout: 'PhotoCraft took too long to finish this edit. Try a smaller image.',
        overflow: 'PhotoCraft printed more output than expected for this edit.',
        refused: 'PhotoCraft could not apply this edit. Check the image and the settings.',
      },
    }),
    validate: () => checkResult(request),
  });
}

async function checkResult({ output, format, signal }: RunRequest) {
  const directory = await realpath(dirname(output));
  return checkOutput({ path: join(directory, basename(output)), format, validate: file => validateOutput({ ...file, directory, signal }) });
}

/**
 * `inspect` has no job staging, so it reads its own private copy in a fresh folder under the work directory, is
 * confined to that folder, and removes it after.
 */
async function inspectImage(input: { command: string; work: string; request: InspectRequest; confinement: Confinement }): Promise<Size> {
  const { command, work, request, confinement } = input;
  const { source: image, name } = photoSource(request.source);
  const base = join(work, 'photocraft');
  await mkdir(base, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(base, 'inspect-'));
  try {
    const source = join(directory, name);
    await stageSource({ source: image, path: source });
    const output = await runConfined({
      command, args: infoArgs(source), signal: request.signal, timeout: limits.inspectMs, label: 'PhotoCraft',
      maxStdout: limits.infoStdout, refuses: refusesInput, env: { TMPDIR: directory }, cwd: directory,
      messages: {
        timeout: 'PhotoCraft took too long to read this image.',
        overflow: 'PhotoCraft described this image in more detail than Sanaa reads.',
        refused: 'PhotoCraft could not read this image. Choose a valid PNG, JPEG, WebP or PSD image.',
      },
    }, { staging: directory, readable: [directory], writable: [directory] }, confinement);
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
