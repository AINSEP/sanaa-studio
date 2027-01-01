import { link, lstat, mkdir, opendir, realpath, rm, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { craftRasterLimits, mediaKindOf, psdMime, Refusal, type Asset, type CraftRelease } from '@sanaa/contracts';
import type { DocumentEdit, DocumentEngine, DocumentResult, DocumentWork } from '@sanaa/craft/document';
import { atStep, sameStep } from '@sanaa/craft/catalog';
import { CraftFailure, failureChars } from '@sanaa/craft/job';
import type { CraftStep } from '@sanaa/craft/ports';
import { fileLimit, inspectMedia, uploadByteLimit } from '../media/inspect.js';
import { projectEngine } from '../media/projects.js';
import { ProgramFailure, type ProgramRequest } from '../process.js';
import { runConfined, type Confinement } from './confined.js';
import type { DiscoveryDescriptor } from './discovery.js';
import { createCraftEngine, type EngineLauncher, type EngineOptions } from './engine.js';
import { checkOutputFile, copySource, redactor } from './files.js';
import { folderBytes, guardLimits } from './guards.js';
import { callTool, homeEnv, LongReply, runSession, type HeadlessFolders, type HeadlessProtocol, type JobHelper } from './headless.js';
import { readImageHeader, readPsdSize } from './image-header.js';
import { pinnedProgram, pinnedVersion } from './pinned.js';

type Source = { path: string; mime: Asset['mime'] };
type Job = { directory: string; signal: AbortSignal };
export type DocumentProgram = {
  release: CraftRelease;
  protocol: HeadlessProtocol;
  command?: { tool: string; key: 'id' | 'command' };
  /** The versions discovery accepts, for an engine that runs on more than its pinned release. */
  acceptsVersion?: DiscoveryDescriptor['acceptsVersion'];
};
type Output = { path: string; mime: Asset['mime']; native?: string };
type Commands = {
  tool(name: string, args: object, label?: string): Promise<string>;
  command(step: CraftStep, label?: string): Promise<string>;
  redact(text: string): string;
};
type Cli = Omit<ProgramRequest, 'signal' | 'cwd' | 'env'> & { signal?: AbortSignal };
type CliScope = 'read' | 'output' | 'staging';

export type DocumentSession = {
  folders: HeadlessFolders;
  stage(input: { source: Source; name: string; native?: string }): Promise<string>;
  output(name: string): string;
  useOutput(output: Output & { name: string }): Promise<string>;
  collect(name: string, mime: Asset['mime']): Promise<string[]>;
  /** As `collect`, for a folder export whose files differ in type and may sit one folder deep. */
  collectTree(name: string, mimeOf: (file: string) => Asset['mime']): Promise<Collected[]>;
  validate(output: Output): Promise<void>;
  run<T>(options: { launch: EngineLauncher; program: DocumentProgram; readOnly?: boolean; helper?: JobHelper; commands?: number },
    body: (commands: Commands) => Promise<T>): Promise<T>;
  runExternal(request: Cli, confinement: Confinement, scope?: CliScope): Promise<string>;
};

type Artifact = Output & { key: string; extension: string; suffix?: string; name?: string };
export type EngineSession = Omit<DocumentSession, 'run'> & {
  run<T>(body: (commands: Commands) => Promise<T>, helper?: JobHelper): Promise<T>;
  cli(request: Omit<Cli, 'command'>): Promise<string>;
};

type Adapter<Input, Inspect, Inspection, Format extends string> = {
  options: EngineOptions;
  program: DocumentProgram;
  edit(work: DocumentEdit<Input, Format>, session: EngineSession): Promise<DocumentResult<Artifact>>;
  inspect(work: DocumentWork<Inspect>, session: EngineSession): Promise<Inspection>;
  read?(work: Omit<DocumentWork<Inspect>, 'sources'>, session: EngineSession): Promise<Inspection>;
};

/** Bind engine operations to pinned discovery and verify every file before returning it for publication. */
export function createDocumentEngine<Input, Inspect, Inspection, Format extends string = string>(adapter: Adapter<Input, Inspect, Inspection, Format>): DocumentEngine<Input, Inspect, Inspection, Format> & { launch: EngineLauncher } {
  const { options, program } = adapter;
  return createCraftEngine(options, pinnedProgram(program.release, program.protocol.label), launch => ({
    async edit(work: DocumentEdit<Input, Format>) {
      const session = await engineSession(work, { program, launch, commands: work.plan.steps.length });
      const result = await adapter.edit(work, session);
      await checkArtifacts(session, result.files);
      return result;
    },
    async inspect(work: DocumentWork<Inspect>) {
      return adapter.inspect(work, await engineSession(work, { program, launch, readOnly: true }));
    },
    async read(work: Omit<DocumentWork<Inspect>, 'sources'>) {
      const session = await engineSession(work, { program, launch, readOnly: true });
      return adapter.read ? adapter.read(work, session) : adapter.inspect({ ...work, sources: [] }, session);
    },
  }));
}

async function engineSession(work: Job, config: RunConfig): Promise<EngineSession> {
  const staging = await documentSession({ ...work, diskBytes: config.launch.limits?.diskBytes });
  return {
    ...staging,
    run: (body, helper) => staging.run({ ...config, helper }, body),
    async cli(request) {
      const { command, confinement } = await config.launch();
      return staging.runExternal({ refuses: () => false, ...request, command }, confinement, config.readOnly ? 'read' : 'output');
    },
  };
}

async function checkArtifacts(staging: Pick<DocumentSession, 'validate'>, files: readonly Output[]): Promise<void> {
  if (files.length === 0 || files.length > 640) throw new Error('A Craft job must save between 1 and 640 files.');
  if (new Set(files.map(file => file.path)).size !== files.length) throw new Error('The engine returned duplicate output files.');
  for (const file of files) await staging.validate(file);
}

/** One private, host-owned staging folder per job. Adapters supply command details and requested formats. */
export async function documentSession({ directory, signal, diskBytes = guardLimits().diskBytes }: Job & { diskBytes?: number }): Promise<DocumentSession> {
  signal.throwIfAborted();
  const root = await realpath(directory);
  const folders = { input: join(root, 'in'), output: join(root, 'out'), home: join(root, 'home') };
  await Promise.all(Object.values(folders).map(path => mkdir(path, { mode: 0o700 })));
  await mkdir(join(folders.home, 'tmp'), { mode: 0o700 });
  const source = sourceStager({ directory: folders.input, signal, diskBytes });
  const validate: DocumentSession['validate'] = output => validateOutput({ ...output, directory: folders.output, signal });
  return {
    folders,
    stage: source.stage,
    async useOutput(output) {
      await validate(output);
      return source.move(output);
    },
    output: name => fileIn(folders.output, name),
    collect: async (name, mime) => {
      const files = await collectOutputs({ directory: folders.output, signal, name, mimeOf: () => mime, list: flatOutputs, place: shown => shown });
      return files.map(file => file.path);
    },
    // Two exported folders can hold the same names, so each file gets a path of its own and keeps its name apart.
    collectTree: (name, mimeOf) => collectOutputs({
      directory: folders.output, signal, name, mimeOf, list: nestedOutputs, place: (shown, index) => name + '-' + index + extname(shown),
    }),
    validate,
    run: (options, body) => runDocument({ ...options, folders, signal }, body),
    runExternal: (request, confinement, scope) => runCli({ request, confinement, folders, signal, scope }),
  };
}

function fileIn(folder: string, name: string) {
  if (!name || name === '.' || name === '..' || basename(name) !== name || name.includes('\\') || /\p{Cc}/u.test(name)) {
    throw new Refusal('invalid_input', 'Choose a plain staging file name.');
  }
  return join(folder, name);
}

/** `name` is the one to show; the file's own path in out/ may differ. */
export type Collected = { path: string; name: string };
type Exported = { folder: string; name: string; shown: string };
type Collection = Job & {
  name: string; mimeOf(file: string): Asset['mime']; list(folder: string): Promise<Exported[]>; place(shown: string, index: number): string;
};

/** Move a directory export's verified files to the top of out/ after the program has stopped. */
async function collectOutputs({ directory, signal, name, mimeOf, list, place }: Collection): Promise<Collected[]> {
  const exported = fileIn(directory, name);
  if (await realpath(exported) !== exported) throw new Error('The engine replaced the output directory.');
  const files: Collected[] = [];
  for (const entry of await list(exported)) {
    const path = fileIn(entry.folder, entry.name);
    await validateOutput({ directory: entry.folder, signal, path, mime: mimeOf(entry.name) });
    const flattened = fileIn(directory, place(entry.shown, files.length));
    await moveExclusive(path, flattened);
    files.push({ path: flattened, name: entry.shown });
  }
  return files;
}

async function flatOutputs(folder: string): Promise<Exported[]> {
  return (await outputNames(folder)).map(name => ({ folder, name, shown: name }));
}

/** A file in one of the export's folders takes the folder's name first. A linked folder is not followed. */
async function nestedOutputs(root: string): Promise<Exported[]> {
  const files: Exported[] = [];
  for (const entry of await flatOutputs(root)) {
    const folder = join(root, entry.name);
    if (!(await lstat(folder)).isDirectory()) files.push(entry);
    else files.push(...(await flatOutputs(folder)).map(file => ({ ...file, shown: entry.name + ' - ' + file.name })));
  }
  return files;
}

async function outputNames(directory: string): Promise<string[]> {
  const entries = await opendir(directory);
  const names: string[] = [];
  // The directory iterator closes its handle on completion and on an early throw.
  for await (const entry of entries) {
    if (names.length >= 640) throw new Refusal('invalid_input', 'Export at most 640 files in one job.');
    names.push(entry.name);
  }
  return names.sort();
}

async function moveExclusive(path: string, target: string): Promise<void> {
  await link(path, target);
  try { await unlink(path); }
  catch (error) {
    await rm(target, { force: true });
    throw error;
  }
}

function sourceStager({ directory, signal, diskBytes }: Job & { diskBytes: number }) {
  let remaining = diskBytes;
  const reserve = async (source: Source) => {
    signal.throwIfAborted();
    const bytes = await sourceSize(source);
    if (bytes >= remaining) throw sourceBudget();
    remaining -= bytes;
    return () => { remaining += bytes; };
  };
  return {
    async stage({ source, name, native }: Parameters<DocumentSession['stage']>[0]) {
      const path = fileIn(directory, name);
      const refund = await reserve(source);
      try { await stageSource({ source, path, native }); }
      catch (error) { refund(); throw error; }
      return path;
    },
    async move({ path, mime, name }: Output & { name: string }) {
      const target = fileIn(directory, name);
      const refund = await reserve({ path, mime });
      try { await moveExclusive(path, target); }
      catch (error) { refund(); throw error; }
      return target;
    },
  };
}

/** Copy a source into staging and check the copy against its recorded type and the Craft size limits. */
export async function stageSource({ source, path, native }: { source: Source; path: string; native?: string }) {
  await copySource(source.path, path);
  try {
    const media = await inspectMedia(path);
    if (media.mime !== source.mime) throw new Refusal('invalid_input', 'The source does not match its recorded Library type.');
    await checkRaster(path, media.mime);
    checkNative(media.header, path, native);
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
}

async function checkRaster(path: string, mime: Asset['mime']) {
  if (mime !== psdMime && mediaKindOf(mime) !== 'image') return;
  const size = await rasterSize(path, mime);
  if (!size) throw new Refusal('invalid_input', 'The image header is missing or does not match its type.');
  const { width, height } = size;
  const { side, pixels } = craftRasterLimits;
  if (width > side || height > side || width * height > pixels) {
    throw new Refusal('invalid_input', 'The image is larger than 16384 pixels a side or 268 megapixels.');
  }
}

async function rasterSize(path: string, mime: Asset['mime']) {
  if (mime === psdMime) return readPsdSize(path);
  const header = await readImageHeader(path);
  return header && 'image/' + header.format === mime ? header : undefined;
}

async function sourceSize(source: Source): Promise<number> {
  const file = await lstat(source.path);
  if (!file.isFile()) throw new Refusal('invalid_input', 'Choose a regular Library file.');
  const limit = uploadByteLimit(source.mime);
  if (file.size > limit) throw fileLimit(limit, source.mime);
  return file.size;
}

function sourceBudget() {
  return new Refusal('invalid_input', 'The sources exceed the disk space Sanaa allows for one Craft job.');
}

function checkNative(header: Buffer, path: string, native?: string) {
  if (native && projectEngine(header, path) !== native) throw new Refusal('invalid_input', 'Choose a native ' + native + ' project.');
}

export async function validateOutput({ directory, signal, path, mime, native }: Output & Job) {
  signal.throwIfAborted();
  const invalid = 'The engine did not save a regular file inside its output folder.';
  if (path !== fileIn(directory, basename(path)) || await realpath(dirname(path)) !== directory) throw new Error(invalid);
  const maxBytes = uploadByteLimit(mime);
  await checkOutputFile({ path, maxBytes, invalid, oversized: fileLimit(maxBytes, mime).message });
  const output = await inspectMedia(path, mime === 'application/json' ? { expectedJson: true } : {});
  if (output.mime !== mime) throw new Refusal('invalid_input', 'The engine output does not match the requested file type.');
  await checkRaster(path, output.mime);
  checkNative(output.header, path, native);
}

type RunConfig = Parameters<DocumentSession['run']>[0];
type Run = RunConfig & { folders: HeadlessFolders; signal: AbortSignal };

async function runDocument<T>({ launch, program, folders, signal, readOnly, helper, commands }: Run, body: (commands: Commands) => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const engine = await launch();
  const confinement = await remainingBudget(engine.confinement, folders);
  const redact = await jobRedactor(engine.command, folders, helper);
  const { protocol, release } = program;
  try {
    return await runSession({
      ...engine, confinement, folders, signal, protocol, readOnly, helper, commands, verifyVersion: pinnedVersion(release, protocol.label, program.acceptsVersion),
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

async function runCli({ request, confinement, folders, signal, scope = 'output' }: { request: Cli; confinement: Confinement; folders: HeadlessFolders; signal: AbortSignal; scope?: CliScope }) {
  const budget = await remainingBudget(confinement, folders);
  const redact = await jobRedactor(request.command, folders);
  const cancel = request.signal ? AbortSignal.any([signal, request.signal]) : signal;
  try {
    return redact(await runConfined({
      ...request, signal: cancel, cwd: folders.home, env: homeEnv(folders.home),
    }, cliFolders(folders, scope), scope === 'staging' ? confinement : budget));
  } catch (error) {
    const refusal = cliRefusal(error);
    throw redactFailure(refusal ?? error, redact);
  }
}

function cliFolders(folders: HeadlessFolders, scope: CliScope) {
  const staging = dirname(folders.input);
  const writable = { read: [folders.home], output: [folders.output, folders.home], staging: [staging] };
  return { staging, readable: [staging], writable: writable[scope] };
}

function cliRefusal(error: unknown): Refusal | undefined {
  if (!(error instanceof ProgramFailure) || !error.message.includes(' exited with code ')) return;
  const message = /^error:\s*([^\r\n]+)/im.exec(error.stderr)?.[1];
  if (message) return new Refusal('invalid_input', message.slice(0, failureChars));
}

async function remainingBudget(confinement: Confinement, { input }: HeadlessFolders): Promise<Confinement> {
  const { limits } = confinement;
  const diskBytes = limits.diskBytes - await folderBytes([input], limits.diskEntries);
  if (diskBytes <= 0) throw sourceBudget();
  return { ...confinement, limits: { ...limits, diskBytes } };
}

function jobRedactor(command: string, folders: HeadlessFolders, helper?: JobHelper) {
  const helpers: [string, string][] = helper ? [[dirname(helper.program), '<helper>']] : [];
  return redactor([[dirname(folders.input), '<job>'], [dirname(command), '<engine>'], ...helpers, [homedir(), '~']]);
}

function redactFailure(error: unknown, redact: (text: string) => string): unknown {
  if (error instanceof CraftFailure) return sameStep(error, new CraftFailure(error.code, redact(error.message), error.status));
  if (error instanceof Refusal) return sameStep(error, new Refusal(error.code, redact(error.message)));
  return error;
}

// A step's reply too long to read would otherwise be an incident, which tells the AI nothing it can change.
function tooLong(error: unknown, command: string, index: number) {
  if (!(error instanceof LongReply)) return error;
  return new Refusal('invalid_input', 'Step ' + (index + 1) + ' (' + command + '): ' + error.message + ' Studio cannot read it,'
    + ' so this job saved nothing. Run the job without this command: one which returns a whole file in its reply cannot be'
    + ' used here. To get a file, use the Studio export tool.');
}

export async function runSteps(input: { steps: readonly CraftStep[]; signal: AbortSignal; progress(value: number): void }, { command, redact }: Pick<Commands, 'command' | 'redact'>): Promise<string[]> {
  const texts: string[] = [];
  for (const [index, step] of input.steps.entries()) {
    input.signal.throwIfAborted();
    const reply = await command(step, 'Step ' + (index + 1) + ' (' + step.command + ')')
      .catch((error: unknown) => { throw atStep(tooLong(error, step.command, index), step.command); });
    texts.push(redact(reply));
    input.progress((index + 1) / (input.steps.length + 1));
  }
  return texts;
}
