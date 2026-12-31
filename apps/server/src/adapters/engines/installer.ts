import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, rmdir, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { installPinnedRelease, ReleaseInstallError, type DownloadTimeouts, type UnpackLimits, type UrlPolicy } from '@jini-ai/platform/installer';
import { engineNotice, Refusal, type CraftRelease, type EngineBuild, type EngineProgress, type ModuleInstaller } from '@sanaa/contracts';
import { createConfinement, runConfined, type Confinement } from '../craft/confined.js';
import { buildFor, supportsPlatform, targetPlatform, unavailablePlatform } from '../craft/release.js';
import { parseEngineVersion, releaseVersionOutput } from '../craft/version.js';

export type InstallerOptions = {
  /** Sanaa's data folder; engines live in `engines/<id>/<version>/` under it. */
  root: string;
  /** `<process.platform>-<process.arch>` unless a test names another computer. */
  platform?: string;
  /** Narrows which HTTPS addresses a download may visit, on the first request and every redirect. Plain HTTP is always refused. */
  allowUrl?: UrlPolicy;
  /** The built-in `fetch` unless a test serves its own archives. */
  fetch?: typeof fetch;
  timeouts?: DownloadTimeouts;
  limits?: UnpackLimits;
  confinement?: Partial<Confinement>;
  /** Free bytes on the volume holding `path`; `fs.statfs` unless a test fakes a full disk. */
  freeSpace?(path: string): Promise<number>;
};

/** The most a release may unpack to, unless it states its own `limits`. */
export const defaultUnpackLimits: UnpackLimits = { entries: 256, bytes: 512 * 1024 * 1024 };

const defaults = {
  timeouts: { connectMs: 30_000, idleMs: 60_000 },
  limits: defaultUnpackLimits,
  /** Room kept free beyond the archive and its unpacked files. */
  marginBytes: 64 * 1024 * 1024,
  versionMs: 15_000,
};
type Network = Pick<InstallerOptions, 'allowUrl' | 'fetch'>;
type Context = Required<Omit<InstallerOptions, 'confinement' | keyof Network>> & Pick<InstallerOptions, 'confinement'> & {
  network: Network; engines: string; staging: string; trash: string;
};

/**
 * The production `ModuleInstaller`. Jini's pinned-release installer works in `engines/.staging/<random>/`, on the same
 * volume as the target: the download must have the pinned length and SHA-256 before anything is unpacked, and the
 * unpacked program must report the pinned version (a `files` release has no program to run). Only then is the staged
 * folder renamed into place; a previous folder there is moved to `engines/.trash/` first and deleted after. Removal
 * also goes through `.trash/`, and `sweep` clears both at startup, so an interrupted install or removal never leaves a
 * half-written engine where Sanaa looks for it.
 */
export function createEngineInstaller(options: InstallerOptions): ModuleInstaller {
  const engines = join(options.root, 'engines');
  const context: Context = {
    root: options.root, confinement: options.confinement, engines, staging: join(engines, '.staging'), trash: join(engines, '.trash'),
    platform: options.platform ?? process.platform + '-' + process.arch,
    network: { ...options.allowUrl ? { allowUrl: options.allowUrl } : {}, ...options.fetch ? { fetch: options.fetch } : {} },
    timeouts: options.timeouts ?? defaults.timeouts, limits: options.limits ?? defaults.limits, freeSpace: options.freeSpace ?? available,
  };
  const build = (release: CraftRelease) => buildFor(release, context.platform);
  return {
    supports: release => supportsPlatform(release, targetPlatform(context.platform)),
    build,
    present: artifact => {
      const current = build(artifact);
      const needsMode = artifact.kind !== 'files' && !context.platform.startsWith('win32-');
      return current !== undefined && present(join(folder(context, artifact), current.executable), needsMode);
    },
    install: request => install(context, { ...request, build: build(request.artifact) }),
    remove: async artifact => {
      await discard(context, folder(context, artifact));
      await rmdir(dirname(folder(context, artifact))).catch(() => undefined);
    },
    sweep: async () => { await Promise.all([rm(context.staging, { recursive: true, force: true }), rm(context.trash, { recursive: true, force: true })]); },
  };
}

const folder = (context: Context, value: CraftRelease) => join(context.engines, value.id, value.version);

function present(path: string, needsMode: boolean) {
  try {
    const info = statSync(path);
    return info.isFile() && (!needsMode || (info.mode & 0o111) !== 0);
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
  const { build, signal, progress, artifact } = request;
  if (!build) throw new Refusal('unavailable', unavailablePlatform);
  await mkdir(context.staging, { recursive: true, mode: 0o700 });
  const work = await mkdtemp(join(context.staging, artifact.id + '-'));
  const report = (phase: EngineProgress['phase'], bytes = build.size) => { progress({ phase, bytes, total: build.size }); };
  try {
    await ensureSpace(context, build);
    const staged = join(work, 'engine');
    await stage({ context, build, artifact, signal, report, target: staged });
    signal.throwIfAborted();
    await replace({ staged, target: folder(context, artifact), trash: context.trash });
    report('done');
  } catch (error) {
    throw refusalFor(error, build);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** `publish` only moves the checked folder to `target`, inside staging, so it has no phase of its own. */
const phases = { download: 'downloading', verify: 'verifying', unpack: 'unpacking', check: 'checking', publish: undefined } as const;

type Staging = {
  context: Context; build: EngineBuild; artifact: CraftRelease; signal: AbortSignal; target: string;
  report(phase: EngineProgress['phase'], bytes: number): void;
};

/** Jini downloads, verifies and unpacks the pinned release into `target`; notices and the version check are Sanaa's. */
function stage({ context, build, artifact, signal, target, report }: Staging) {
  const release = {
    url: build.url, size: build.size, sha256: build.sha256, root: build.root, executable: build.executable, unpackedSize: build.unpackedSize,
    // A `files` release has no program, so nothing in it is made executable.
    runnable: artifact.kind !== 'files',
  };
  return installPinnedRelease(release, {
    target, signal, timeouts: context.timeouts, ...context.network,
    limits: { entries: artifact.limits?.entries ?? context.limits.entries, bytes: artifact.limits?.unpackedBytes ?? context.limits.bytes },
    progress: ({ phase, bytes }) => {
      const shown = phases[phase];
      if (shown) report(shown, bytes);
    },
    validate: async ({ directory }) => {
      await writeNotices(directory, artifact.notices ?? []);
      await checkProgram({ context, staged: directory, build, artifact, signal });
    },
  });
}

const fullDisk = new Set(['ENOSPC', 'EDQUOT']);
/** Whether a file system error means the disk, or the user's quota on it, is full. */
const isDiskFull = (error: unknown) => error instanceof Error && fullDisk.has(String((error as NodeJS.ErrnoException).code));

/** Jini speaks of a release, and words two refusals differently from the text owners already know. */
const wording = [['release archive', 'engine archive'], ['an encrypted file', 'encrypted files'], ['a required file is missing', 'the program is missing']] as const;
const engineWording = (message: string) => wording.reduce((text, [theirs, ours]) => text.replace(theirs, ours), message);

/** Why an install failed, as a refusal the owner reads. A cancellation or an unexpected error passes through. */
function refusalFor(error: unknown, build: EngineBuild) {
  if (isDiskFull(error)) return noRoom(build);
  if (!(error instanceof ReleaseInstallError)) return error;
  if (error.code === 'disk_full') return noRoom(build);
  if (error.code === 'download_failed') return Object.assign(new Refusal('unavailable', error.message), { cause: error });
  if (error.code === 'digest_mismatch') return new Refusal('invalid_input', 'The download did not match its published checksum, so it was not installed. Try again.');
  return new Refusal('invalid_input', engineWording(error.message));
}

async function writeNotices(staged: string, notices: NonNullable<CraftRelease['notices']>) {
  if (!notices.length) return;
  const directory = join(staged, 'NOTICES');
  await mkdir(directory, { mode: 0o755 });
  for (const value of notices) {
    const { name, text } = engineNotice.parse(value);
    await writeFile(join(directory, name), text, { flag: 'wx', mode: 0o644 });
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

/** A `files` release has no program to ask. */
async function checkProgram(staged: Parameters<typeof checkVersion>[0]) {
  if (staged.artifact.kind !== 'files') await checkVersion(staged);
}

/** The staged program checks its pinned version under the same guards as a job, with nowhere to write. */
async function checkVersion({ context, staged, build, artifact, signal }: {
  context: Context; staged: string; build: EngineBuild; artifact: CraftRelease; signal: AbortSignal;
}) {
  const confinement = createConfinement({ root: context.root, install: staged, label: build.executable, sandbox: artifact.sandbox, overrides: context.confinement });
  const output = await runConfined({
    command: join(staged, build.executable), args: ['--version'], cwd: staged, signal,
    timeout: defaults.versionMs, label: build.executable, maxStdout: 1024 * 1024, refuses: () => false,
    messages: { timeout: 'The downloaded engine did not start in time.', overflow: 'The downloaded engine printed an unexpected version.', refused: 'The downloaded engine did not run.' },
  }, { readable: artifact.sandbox === 'staging-only' || process.platform === 'linux' ? [] : [staged], writable: [] }, confinement);
  const { name, version } = parseEngineVersion(releaseVersionOutput(output, artifact.versionOutput));
  if (name !== basename(build.executable).replace(/\.exe$/i, '') || version !== artifact.version) {
    throw new Refusal('invalid_input', 'The downloaded engine is not version ' + artifact.version + ', so it was not installed.');
  }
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
