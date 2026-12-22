import { constants, statSync, type Stats } from 'node:fs';
import { access, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { Refusal, type CraftEngineStatus, type CraftRelease } from '@sanaa/contracts';
import type { ProgramRequest } from '../process.js';
import { runConfined, type Confinement } from './confined.js';
import { buildFor, supportsPlatform, unavailablePlatform } from './release.js';
import { parseEngineVersion, releaseVersionOutput } from './version.js';

export type DiscoveryOptions = {
  root: string; override?: string; platform?: NodeJS.Platform; arch?: string;
};
export type DiscoveryDescriptor = {
  release: CraftRelease; label: string; executable: string; versionName?: string; versionStdout?: number;
  acceptsVersion(version: string): string | undefined;
  messages: {
    override: string; missing: string; overrideMissing: string; notFile: string; notExecutable: string;
    launch: string; noVersion?: string; unsupported(version: string): string; versionRun: ProgramRequest['messages'];
  };
};

type Verified = { command: string; status: Extract<CraftEngineStatus, { ready: true }> };
type Outcome = Verified | { message: string };
type Context = { options: DiscoveryOptions; descriptor: DiscoveryDescriptor; confinement: Confinement };

type Found = { path: string; folder?: string } | { message: string };

function programPath({ options, descriptor }: Context): Found {
  const platform = options.platform ?? process.platform;
  if (!supportsPlatform(descriptor.release, platform)) return { message: unavailablePlatform };
  if (options.override !== undefined) {
    return isAbsolute(options.override) ? { path: options.override } : { message: descriptor.messages.override };
  }
  const { release, executable } = descriptor;
  const name = buildFor(release, platform + '-' + (options.arch ?? process.arch))?.executable
    ?? (platform === 'win32' ? executable + '.exe' : executable);
  const folder = managedFolder(options.root, release);
  return { path: join(folder, name), folder };
}

function managedFolder(root: string, release: CraftRelease) {
  return join(root, 'engines', release.id, release.version);
}

/** A managed program must resolve inside its own version folder, so a planted link cannot widen what the sandbox reads. */
async function resolveProgram(found: { path: string; folder?: string }, { options, descriptor }: Context) {
  const command = await realpath(found.path);
  if (found.folder === undefined) return command;
  const inside = relative(managedFolder(await realpath(options.root), descriptor.release), command);
  if (inside.startsWith('..') || isAbsolute(inside)) throw new Refusal('unavailable', outsideFolder);
  return command;
}

const outsideFolder = 'The installed engine file points outside its engine folder. Remove and reinstall the engine.';

/** A cheap presence check and one confined version check per exact executable, shared by concurrent callers. */
export function createDiscovery(context: Context) {
  let cached: { key: string; verified: Verified } | undefined;
  let pending: Promise<Outcome> | undefined;
  const check = async (): Promise<Outcome> => {
    const found = programPath(context);
    if ('message' in found) return found;
    try {
      await context.confinement.sandbox.ready?.();
      const command = await resolveProgram(found, context);
      const info = await stat(command);
      const problem = fileProblem(info, context);
      if (problem) return { message: problem };
      const key = [command, info.size, info.mtimeMs, info.ctimeMs, info.ino, info.mode].join(':');
      if (cached?.key === key) return cached.verified;
      if ((context.options.platform ?? process.platform) !== 'win32') await access(command, constants.X_OK);
      const outcome = await verifyProgram(command, context);
      if ('command' in outcome) cached = { key, verified: outcome };
      return outcome;
    } catch (error) {
      return { message: launchProblem(error, context) };
    }
  };
  return {
    verify() {
      pending ??= check().then(outcome => {
        if ('message' in outcome) cached = undefined;
        return outcome;
      }).finally(() => { pending = undefined; });
      return pending;
    },
    present: () => present(context),
  };
}

function present(context: Context): { ok: true } | { ok: false; message: string } {
  const found = programPath(context);
  if ('message' in found) return { ok: false, message: found.message };
  try {
    const problem = fileProblem(statSync(found.path), context);
    return problem ? { ok: false, message: problem } : { ok: true };
  } catch {
    return { ok: false, message: missing(context) };
  }
}

function fileProblem(info: Stats, { options, descriptor: { messages } }: Context) {
  if (!info.isFile()) return messages.notFile;
  if ((options.platform ?? process.platform) !== 'win32' && !(info.mode & 0o111)) return messages.notExecutable;
  return undefined;
}

function missing({ options, descriptor: { messages } }: Context) {
  return options.override === undefined ? messages.missing : messages.overrideMissing;
}

function launchProblem(error: unknown, context: Context) {
  if (error instanceof Refusal && error.code === 'unavailable') return error.message;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'ENOENT' || code === 'ENOTDIR') return missing(context);
  return code === 'EACCES' ? context.descriptor.messages.notExecutable : context.descriptor.messages.launch;
}

async function verifyProgram(command: string, { descriptor, confinement, options }: Context): Promise<Outcome> {
  const output = await runConfined({
    command, args: ['--version'], signal: AbortSignal.timeout(16_000), timeout: 15_000, label: descriptor.label,
    maxStdout: descriptor.versionStdout ?? 1024 * 1024, refuses: () => false, cwd: dirname(command), messages: descriptor.messages.versionRun,
  }, { readable: descriptor.release.sandbox === 'staging-only' || (options.platform ?? process.platform) === 'linux' ? [] : [dirname(command)], writable: [] }, confinement);
  const parsed = parseReported(output, descriptor);
  if ('message' in parsed) return parsed;
  const version = descriptor.acceptsVersion(parsed.version);
  if (!version) return { message: descriptor.messages.unsupported(parsed.version) };
  return { command, status: { ready: true, engine: { id: descriptor.executable, version } } };
}

function parseReported(output: string, descriptor: DiscoveryDescriptor) {
  try {
    const parsed = parseEngineVersion(releaseVersionOutput(output, descriptor.release.versionOutput));
    const expected = descriptor.versionName ?? descriptor.executable.replace(/\.exe$/i, '');
    if (parsed.name === expected) return parsed;
    return { message: descriptor.messages.noVersion ?? 'The engine did not report its version as "' + expected + ' version".' };
  } catch (error) {
    if (error instanceof Refusal) return { message: descriptor.messages.noVersion ?? error.message };
    throw error;
  }
}
