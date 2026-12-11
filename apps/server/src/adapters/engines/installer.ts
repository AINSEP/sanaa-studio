import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, rmdir, statfs } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Refusal, type EngineArtifact, type EngineBuild, type EngineProgress, type ModuleInstaller } from '@sanaa/contracts';
import { runProgram } from '../process.js';
import { download, httpsOnly, type DownloadTimeouts, type UrlPolicy } from './download.js';
import { isDiskFull } from './files.js';
import { unpack, type UnpackLimits } from './unzip.js';

export type InstallerOptions = {
  /** Sanaa's data folder; engines live in `engines/<id>/<version>/` under it. */
  root: string;
  /** `<process.platform>-<process.arch>` unless a test names another computer. */
  platform?: string;
  /** Which URLs downloads may visit; HTTPS only unless a test serves its own archives. */
  policy?: UrlPolicy;
  timeouts?: DownloadTimeouts;
  limits?: UnpackLimits;
  /** Free bytes on the volume holding `path`; `fs.statfs` unless a test fakes a full disk. */
  freeSpace?(path: string): Promise<number>;
  /** Runs the downloaded program's version check; production passes the confined runner. */
  run?: typeof runProgram;
};

const defaults = {
  timeouts: { connectMs: 30_000, idleMs: 60_000 },
  limits: { entries: 256, bytes: 512 * 1024 * 1024 },
  /** Room kept free beyond the archive and its unpacked files. */
  marginBytes: 64 * 1024 * 1024,
  versionMs: 15_000,
};
type Context = Required<Omit<InstallerOptions, 'root'>> & { engines: string; staging: string; trash: string };

/**
 * The production `ModuleInstaller`. A download streams into `engines/.staging/<random>/` on the same volume as its
 * target, must have the pinned length and SHA-256 before anything is unpacked, is unpacked by `unzip.ts`, and its
 * program must report the pinned version. Only then is the staged folder renamed into place; a previous folder there
 * is moved to `engines/.trash/` first and deleted after. Removal also goes through `.trash/`, and `sweep` clears both
 * at startup, so an interrupted install or removal never leaves a half-written engine where Sanaa looks for it.
 */
export function createEngineInstaller(options: InstallerOptions): ModuleInstaller {
  const engines = join(options.root, 'engines');
  const context: Context = {
    engines, staging: join(engines, '.staging'), trash: join(engines, '.trash'),
    platform: options.platform ?? process.platform + '-' + process.arch, policy: options.policy ?? httpsOnly,
    timeouts: options.timeouts ?? defaults.timeouts, limits: options.limits ?? defaults.limits, freeSpace: options.freeSpace ?? available,
    run: options.run ?? runProgram,
  };
  const build = (artifact: EngineArtifact) => (artifact.artifacts as Partial<Record<string, EngineBuild>>)[context.platform];
  return {
    build,
    present: artifact => present(join(folder(context, artifact), program(artifact))),
    install: request => install(context, { ...request, build: build(artifact(request)) }),
    remove: async artifact => {
      await discard(context, folder(context, artifact));
      await rmdir(dirname(folder(context, artifact))).catch(() => undefined);
    },
    sweep: async () => { await Promise.all([rm(context.staging, { recursive: true, force: true }), rm(context.trash, { recursive: true, force: true })]); },
  };
}

const artifact = (request: { artifact: EngineArtifact }) => request.artifact;
const folder = (context: Context, value: EngineArtifact) => join(context.engines, value.id, value.version);
/** Every build of one engine names the same program, so a listing can look for it even on a computer without a build. */
const program = (value: EngineArtifact) => Object.values(value.artifacts)[0]?.executable ?? value.id;

function present(path: string) {
  try {
    const info = statSync(path);
    return info.isFile() && (process.platform === 'win32' || (info.mode & 0o111) !== 0);
  } catch {
    return false;
  }
}

async function available(path: string) {
  const info = await statfs(path);
  return info.bavail * info.bsize;
}

type InstallRequest = Parameters<ModuleInstaller['install']>[0] & { build: EngineBuild | undefined };

async function install(context: Context, request: InstallRequest) {
  const { build, signal, progress } = request;
  if (!build) throw new Refusal('unavailable', 'This engine is not available for this computer yet.');
  await mkdir(context.staging, { recursive: true, mode: 0o700 });
  const work = await mkdtemp(join(context.staging, request.artifact.id + '-'));
  try {
    await ensureSpace(context, build);
    const archive = join(work, 'download.zip');
    const report = (phase: EngineProgress['phase'], bytes = build.size) => { progress({ phase, bytes, total: build.size }); };
    report('downloading', 0);
    const digest = await download({ url: build.url, size: build.size, target: archive, signal, policy: context.policy, timeouts: context.timeouts, progress: bytes => { report('downloading', bytes); } });
    report('verifying');
    if (digest !== build.sha256) throw new Refusal('invalid_input', 'The download did not match its published checksum, so it was not installed. Try again.');
    const unpacked = join(work, 'engine');
    await mkdir(unpacked, { mode: 0o755 });
    report('unpacking');
    await unpack({ archive, target: unpacked, root: build.root, executable: build.executable, signal, limits: context.limits });
    await rm(archive, { force: true });
    report('checking');
    await checkVersion({ command: join(unpacked, build.executable), name: build.executable, version: request.artifact.version }, signal, context.run);
    signal.throwIfAborted();
    await replace({ staged: unpacked, target: folder(context, request.artifact), trash: context.trash });
    report('done');
  } catch (error) {
    throw isDiskFull(error) ? noRoom(build) : error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

const needed = (build: EngineBuild) => build.size + build.unpackedSize + defaults.marginBytes;
/** The refusal for a disk too full for this engine, whether found before the download or while writing it. */
const noRoom = (build: EngineBuild) =>
  new Refusal('unavailable', 'There is not enough free disk space for this engine. Free up about ' + Math.ceil(needed(build) / 1_000_000) + ' MB and try again.');

async function ensureSpace(context: Context, build: EngineBuild) {
  if (await context.freeSpace(context.staging) >= needed(build)) return;
  throw noRoom(build);
}

/** The staged program must run and print `<name> <version>` as the first word pair of its `--version` output. */
async function checkVersion(target: { command: string; name: string; version: string }, signal: AbortSignal, run: typeof runProgram) {
  const output = await run({
    command: target.command, args: ['--version'], signal, timeout: defaults.versionMs, label: target.name, maxStdout: 4096,
    cwd: dirname(target.command),
    messages: { timeout: 'The downloaded engine did not start in time.', overflow: 'The downloaded engine printed an unexpected version.', refused: 'The downloaded engine did not run.' },
  });
  const [name, version] = output.trim().split(/\s+/);
  if (name !== target.name || version !== target.version) throw new Refusal('invalid_input', 'The downloaded engine is not version ' + target.version + ', so it was not installed.');
}

/**
 * Rename the staged folder into place. A folder already there is moved to `trash` first; if the rename then fails it
 * is moved back, so the engine that worked before still works. Deleting the old folder is best effort, because
 * startup sweeps the trash.
 */
export async function replace(paths: { staged: string; target: string; trash: string }) {
  await mkdir(dirname(paths.target), { recursive: true, mode: 0o755 });
  const previous = await moveToTrash(paths.trash, paths.target);
  try { await rename(paths.staged, paths.target); }
  catch (error) {
    if (previous) await rename(previous, paths.target).catch(() => undefined);
    throw error;
  }
  if (previous) await rm(previous, { recursive: true, force: true }).catch(() => undefined);
}

/** Take a folder out of place through the trash; deleting it from there is best effort, like `replace`. */
async function discard(context: Context, path: string) {
  const moved = await moveToTrash(context.trash, path);
  if (moved) await rm(moved, { recursive: true, force: true }).catch(() => undefined);
}

async function moveToTrash(trash: string, path: string) {
  await mkdir(trash, { recursive: true, mode: 0o700 });
  const destination = join(trash, randomUUID());
  try {
    await rename(path, destination);
    return destination;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
