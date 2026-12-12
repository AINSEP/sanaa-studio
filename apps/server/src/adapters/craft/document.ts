import { link, lstat, mkdir, opendir, realpath, rm, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { mediaByteLimit, mediaKindOf, Refusal, type Asset, type CraftRelease } from '@sanaa/contracts';
import type { DocumentEdit, DocumentEngine, DocumentPlan, DocumentResult, DocumentWork } from '@sanaa/craft/document';
import { CraftFailure } from '@sanaa/craft/job';
import type { CraftStep } from '@sanaa/craft/ports';
import { fileLimit, inspectMedia } from '../media/inspect.js';
import { projectEngine } from '../media/projects.js';
import { ProgramFailure, type ProgramRequest } from '../process.js';
import { runConfined, type Confinement } from './confined.js';
import { createCraftEngine, type EngineLaunch, type EngineOptions } from './engine.js';
import { checkOutputFile, copySource, redactor } from './files.js';
import { folderBytes, guardLimits } from './guards.js';
import { callTool, homeEnv, runSession, type HeadlessFolders, type HeadlessProtocol } from './headless.js';
import { pinnedProgram, pinnedVersion } from './pinned.js';

type Source = { path: string; mime: Asset['mime'] };
type Job = { directory: string; signal: AbortSignal };
export type DocumentProgram = {
  release: CraftRelease;
  protocol: HeadlessProtocol;
  command?: { tool: string; key: 'id' | 'command' };
};
type Output = { path: string; mime: Asset['mime']; native?: string };
type Commands = {
  tool(name: string, args: object, label?: string): Promise<string>;
  command(step: CraftStep, label?: string): Promise<string>;
  redact(text: string): string;
};
type Cli = Omit<ProgramRequest, 'signal' | 'cwd' | 'env'>;

export type DocumentSession = {
  folders: HeadlessFolders;
  stage(input: { source: Source; name: string; native?: string }): Promise<string>;
  output(name: string): string;
  collect(name: string, mime: Asset['mime']): Promise<string[]>;
  validate(output: Output): Promise<void>;
  run<T>(options: { launch(): Promise<EngineLaunch>; program: DocumentProgram; readOnly?: boolean },
    body: (commands: Commands) => Promise<T>): Promise<T>;
  cli(request: Cli, confinement: Confinement, readOnly?: boolean): Promise<string>;
};

type Artifact = Output & { key: string; extension: string; suffix?: string; name?: string };
type EngineSession = {
  staging: DocumentSession;
  run<T>(body: (commands: Commands) => Promise<T>): Promise<T>;
  cli(request: Omit<Cli, 'command'>): Promise<string>;
};

type Adapter<Input, Inspect, Inspection> = {
  options: EngineOptions;
  program: DocumentProgram;
  edit(work: DocumentEdit<DocumentPlan<Input>>, session: EngineSession): Promise<DocumentResult<Artifact>>;
  inspect(work: DocumentWork<Inspect>, session: EngineSession): Promise<Inspection>;
};

/** Bind engine operations to pinned discovery and verify every file before returning it for publication. */
export function createDocumentEngine<Input, Inspect, Inspection>(adapter: Adapter<Input, Inspect, Inspection>): DocumentEngine<Input, Inspect, Inspection> {
  const { options, program } = adapter;
  return createCraftEngine(options, pinnedProgram(program.release, program.protocol.label), launch => ({
    async edit(work: DocumentEdit<DocumentPlan<Input>>) {
      const session = await engineSession(work, { program, launch });
      const result = await adapter.edit(work, session);
      await checkArtifacts(session.staging, result.files);
      return result;
    },
    async inspect(work: DocumentWork<Inspect>) {
      return adapter.inspect(work, await engineSession(work, { program, launch, readOnly: true }));
    },
  }));
}

async function engineSession(work: Job, config: RunConfig): Promise<EngineSession> {
  const staging = await documentSession(work);
  return {
    staging,
    run: body => staging.run(config, body),
    async cli(request) {
      const { command, confinement } = await config.launch();
      return staging.cli({ refuses: () => false, ...request, command }, confinement, config.readOnly);
    },
  };
}

async function checkArtifacts(staging: DocumentSession, files: readonly Output[]): Promise<void> {
  if (files.length === 0 || files.length > 64) throw new Error('A Craft job must save between 1 and 64 files.');
  if (new Set(files.map(file => file.path)).size !== files.length) throw new Error('The engine returned duplicate output files.');
  for (const file of files) await staging.validate(file);
}

/** One private, host-owned staging folder per job. Adapters supply command details and requested formats. */
export async function documentSession({ directory, signal }: Job): Promise<DocumentSession> {
  signal.throwIfAborted();
  const root = await realpath(directory);
  const folders = { input: join(root, 'in'), output: join(root, 'out'), home: join(root, 'home') };
  await Promise.all(Object.values(folders).map(path => mkdir(path, { mode: 0o700 })));
  await mkdir(join(folders.home, 'tmp'), { mode: 0o700 });
  return {
    folders,
    stage: sourceStager(folders.input, signal),
    output: name => fileIn(folders.output, name),
    collect: (name, mime) => collectOutputs({ directory: folders.output, signal, name, mime }),
    validate: output => validateOutput({ ...output, directory: folders.output, signal }),
    run: (options, body) => runDocument({ ...options, folders, signal }, body),
    cli: (request, confinement, readOnly) => runCli({ request, confinement, folders, signal, readOnly }),
  };
}

function fileIn(folder: string, name: string) {
  if (!name || name === '.' || name === '..' || basename(name) !== name || name.includes('\\') || /\p{Cc}/u.test(name)) {
    throw new Refusal('invalid_input', 'Choose a plain staging file name.');
  }
  return join(folder, name);
}

/** Move a directory export's verified files to the top of out/ after the program has stopped. */
async function collectOutputs({ directory, signal, name, mime }: Job & { name: string; mime: Asset['mime'] }): Promise<string[]> {
  const exported = fileIn(directory, name);
  if (await realpath(exported) !== exported) throw new Error('The engine replaced the output directory.');
  const entries = await opendir(exported);
  const files: string[] = [];
  for await (const entry of entries) {
    if (files.length >= 64) throw new Refusal('invalid_input', 'Export at most 64 files in one job.');
    const path = fileIn(exported, entry.name);
    await validateOutput({ directory: exported, signal, path, mime });
    const flattened = fileIn(directory, entry.name);
    await link(path, flattened);
    await unlink(path);
    files.push(flattened);
  }
  return files.sort();
}

function sourceStager(directory: string, signal: AbortSignal): DocumentSession['stage'] {
  let remaining = guardLimits().diskBytes;
  return async ({ source, name, native }) => {
    signal.throwIfAborted();
    const path = fileIn(directory, name);
    remaining -= await sourceSize(source);
    if (remaining < 0) throw sourceBudget();
    await copySource(source.path, path);
    try {
      const media = await inspectMedia(path);
      if (media.mime !== source.mime) throw new Refusal('invalid_input', 'The source does not match its recorded Library type.');
      checkNative(media.header, path, native);
      return path;
    } catch (error) {
      await rm(path, { force: true });
      throw error;
    }
  };
}

async function sourceSize(source: Source): Promise<number> {
  const file = await lstat(source.path);
  if (!file.isFile()) throw new Refusal('invalid_input', 'Choose a regular Library file.');
  const limit = mediaByteLimit(mediaKindOf(source.mime));
  if (file.size > limit) throw fileLimit(limit);
  return file.size;
}

function sourceBudget() {
  return new Refusal('invalid_input', 'The sources exceed the disk space Sanaa allows for one Craft job.');
}

function checkNative(header: Buffer, path: string, native?: string) {
  if (native && projectEngine(header, path) !== native) throw new Refusal('invalid_input', 'Choose a native ' + native + ' project.');
}

async function validateOutput({ directory, signal, path, mime, native }: Output & Job) {
  signal.throwIfAborted();
  const invalid = 'The engine did not save a regular file inside its output folder.';
  if (path !== fileIn(directory, basename(path)) || await realpath(dirname(path)) !== directory) throw new Error(invalid);
  await checkOutputFile({ path, maxBytes: mediaByteLimit(mediaKindOf(mime)), invalid, oversized: 'The output exceeds the Library size limit.' });
  const output = await inspectMedia(path, mime === 'application/json' ? { expectedJson: true } : {});
  if (output.mime !== mime) throw new Refusal('invalid_input', 'The engine output does not match the requested file type.');
  checkNative(output.header, path, native);
}

type RunConfig = Parameters<DocumentSession['run']>[0];
type Run = RunConfig & { folders: HeadlessFolders; signal: AbortSignal };

async function runDocument<T>({ launch, program, folders, signal, readOnly }: Run, body: (commands: Commands) => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const engine = await launch();
  const confinement = await remainingBudget(engine.confinement, folders);
  const redact = await jobRedactor(engine.command, folders);
  const { protocol, release } = program;
  try {
    return await runSession({
      ...engine, confinement, folders, signal, protocol, readOnly, verifyVersion: pinnedVersion(release, protocol.label),
    }, call => {
      const tool: Commands['tool'] = (name, args, label = name) => callTool(call, { name, arguments: args, label }, protocol);
      return body({ tool, redact, command: documentCommand(tool, program.command) });
    });
  } catch (error) { throw redactFailure(error, redact); }
}

function documentCommand(tool: Commands['tool'], config: DocumentProgram['command']): Commands['command'] {
  const { tool: name, key } = config ?? { tool: 'command_run', key: 'command' };
  return ({ command, params }, label = command) => tool(name, { [key]: command, params }, label);
}

async function runCli({ request, confinement, folders, signal, readOnly }: { request: Cli; confinement: Confinement; folders: HeadlessFolders; signal: AbortSignal; readOnly?: boolean }) {
  const budget = await remainingBudget(confinement, folders);
  const redact = await jobRedactor(request.command, folders);
  try {
    return redact(await runConfined({
      ...request, signal, cwd: folders.home, env: homeEnv(folders.home),
    }, { readable: [dirname(folders.input)], writable: readOnly ? [folders.home] : [folders.output, folders.home] }, budget));
  } catch (error) {
    const refusal = cliRefusal(error);
    throw redactFailure(refusal ?? error, redact);
  }
}

function cliRefusal(error: unknown): Refusal | undefined {
  if (!(error instanceof ProgramFailure) || !error.message.includes(' exited with code ')) return;
  const message = /^error:\s*([^\r\n]+)/im.exec(error.stderr)?.[1];
  if (message) return new Refusal('invalid_input', message.slice(0, 600));
}

async function remainingBudget(confinement: Confinement, { input }: HeadlessFolders): Promise<Confinement> {
  const { limits } = confinement;
  const diskBytes = limits.diskBytes - await folderBytes([input], limits.diskEntries);
  if (diskBytes <= 0) throw sourceBudget();
  return { ...confinement, limits: { ...limits, diskBytes } };
}

function jobRedactor(command: string, folders: HeadlessFolders) {
  return redactor([[dirname(folders.input), '<job>'], [dirname(command), '<engine>'], [homedir(), '~']]);
}

function redactFailure(error: unknown, redact: (text: string) => string): unknown {
  if (error instanceof CraftFailure) return new CraftFailure(error.code, redact(error.message), error.status);
  if (error instanceof Refusal) return new Refusal(error.code, redact(error.message));
  return error;
}

export async function runSteps(input: { steps: readonly CraftStep[]; signal: AbortSignal; progress(value: number): void }, { command, redact }: Pick<Commands, 'command' | 'redact'>): Promise<string[]> {
  const texts: string[] = [];
  for (const [index, step] of input.steps.entries()) {
    input.signal.throwIfAborted();
    texts.push(redact(await command(step, 'Step ' + (index + 1) + ' (' + step.command + ')')));
    input.progress((index + 1) / (input.steps.length + 1));
  }
  return texts;
}
