import { constants, statSync, type Stats } from 'node:fs';
import { access, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { Refusal } from '@sanaa/contracts';
import type { EngineStatus } from '@sanaa/photocraft/contracts';
import { runConfined, type Confinement } from './confined.js';

/** The PhotoCraft release Sanaa was qualified against; any 0.24.x from it on is accepted, 0.25 is not. */
export const qualified = { version: '0.24.5', minimum: [0, 24, 5], below: [0, 25, 0] } as const;
export const engineId = 'photocraft-cli';
const versionTimeout = 15_000;

export type DiscoveryOptions = {
  /** Sanaa's data directory; the default program lives under `engines/photocraft/<version>/`. */
  root: string;
  windows: boolean;
  /** `SANAA_PHOTOCRAFT_PATH`. When set it must be absolute and valid; there is no fallback. */
  override?: string;
};
/** A verified program: the resolved file to launch, and the status that names it for provenance. */
export type Verified = { command: string; status: Extract<EngineStatus, { ready: true }> };
type Outcome = Verified | { message: string };

/** Where Sanaa looks for the program: the override, or the fixed data-directory path. `PATH` is never searched. */
export function programPath(options: DiscoveryOptions): { path: string } | { message: string } {
  if (options.override !== undefined) {
    if (!isAbsolute(options.override)) return { message: 'SANAA_PHOTOCRAFT_PATH must be an absolute path to photocraft-cli. Fix it and restart Sanaa.' };
    return { path: options.override };
  }
  return { path: join(options.root, 'engines', 'photocraft', qualified.version, options.windows ? engineId + '.exe' : engineId) };
}

/**
 * Finds and verifies the separately installed `photocraft-cli`. `present` is a cheap synchronous file check for Add;
 * `verify` also runs `--version` and caches the result for the exact file, keyed by its real path, size, times, inode
 * and mode, so a replaced, touched or re-permissioned file is checked again. Concurrent checks share one launch.
 * `--version` runs under `confinement` like every other launch, with nowhere to write; a sandbox that cannot start
 * leaves the engine unverified with the sandbox's own message.
 */
export function createDiscovery(options: DiscoveryOptions, confinement: Confinement) {
  let cached: { key: string; verified: Verified } | undefined;
  let pending: Promise<Outcome> | undefined;
  const check = async (): Promise<Outcome> => {
    const found = programPath(options);
    if ('message' in found) return found;
    try {
      const command = await realpath(found.path);
      const info = await stat(command);
      const problem = fileProblem(info, options.windows);
      if (problem) return { message: problem };
      const key = [command, info.size, info.mtimeMs, info.ctimeMs, info.ino, info.mode].join(':');
      if (cached?.key === key) return cached.verified;
      cached = undefined;
      if (!options.windows) await access(command, constants.X_OK);
      const version = await reportedVersion(command, confinement);
      if (!version) return { message: 'This PhotoCraft program did not report a version. Install photocraft-cli ' + qualified.version + '.' };
      if (!inRange(version)) return { message: 'PhotoCraft ' + version.join('.') + ' is not supported. Install photocraft-cli ' + qualified.version + '.' };
      const verified: Verified = { command, status: { ready: true, engine: { id: engineId, version: version.join('.') } } };
      cached = { key, verified };
      return verified;
    } catch (error) {
      return { message: launchProblem(error, options) };
    }
  };
  const verify = () => {
    pending ??= check().then(outcome => {
      if ('message' in outcome) cached = undefined;
      return outcome;
    }).finally(() => { pending = undefined; });
    return pending;
  };
  return {
    verify,
    /** Whether a regular executable file is where Sanaa looks. Synchronous and cheap; `verify` still checks its version. */
    present(): { ok: true } | { ok: false; message: string } {
      const found = programPath(options);
      if ('message' in found) return { ok: false, message: found.message };
      try {
        const problem = fileProblem(statSync(found.path), options.windows);
        return problem ? { ok: false, message: problem } : { ok: true };
      } catch {
        return { ok: false, message: installMessage(options) };
      }
    },
  };
}

function fileProblem(info: Stats, windows: boolean) {
  if (!info.isFile()) return 'The PhotoCraft path is not a file. Point it at photocraft-cli ' + qualified.version + '.';
  if (!windows && !(info.mode & 0o111)) return 'The PhotoCraft program is not executable. Allow it to run, then try again.';
  return undefined;
}

function launchProblem(error: unknown, options: DiscoveryOptions) {
  // A sandbox that cannot start, or a timeout, already explains itself.
  if (error instanceof Refusal && error.code === 'unavailable') return error.message;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'ENOENT' || code === 'ENOTDIR') return installMessage(options);
  if (code === 'EACCES') return 'The PhotoCraft program is not executable. Allow it to run, then try again.';
  return 'PhotoCraft did not run. Reinstall photocraft-cli ' + qualified.version + '.';
}

function installMessage(options: DiscoveryOptions) {
  if (options.override !== undefined) return 'No PhotoCraft program was found at SANAA_PHOTOCRAFT_PATH. Fix the path and restart Sanaa.';
  return 'PhotoCraft\'s engine is not installed. The owner can install it from the Modules tab, or put photocraft-cli ' + qualified.version
    + ' in Sanaa\'s data folder under engines/photocraft/' + qualified.version + '/, or set SANAA_PHOTOCRAFT_PATH to its absolute path.';
}

/**
 * `photocraft-cli --version` in the sandbox, with its install folder as its working directory and nowhere to write. Any
 * non-zero exit is a failure, never an input refusal, so a sandbox that refused to start is recognised as one.
 */
async function reportedVersion(command: string, confinement: Confinement) {
  const output = await runConfined({
    command, args: ['--version'], signal: AbortSignal.timeout(versionTimeout + 1000), timeout: versionTimeout, label: 'PhotoCraft', maxStdout: 4096,
    refuses: () => false, cwd: dirname(command),
    messages: { timeout: 'PhotoCraft did not start in time.', overflow: 'PhotoCraft printed an unexpected version.', refused: 'PhotoCraft did not report its version.' },
  }, { readable: [], writable: [] }, confinement);
  const match = /^photocraft-cli (\d+)\.(\d+)\.(\d+)(?:\s|$)/.exec(output);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

function inRange(version: number[]) {
  const compare = (other: readonly number[]) => version.reduce((order, part, index) => order || Math.sign(part - other[index]!), 0);
  return compare(qualified.minimum) >= 0 && compare(qualified.below) < 0;
}
