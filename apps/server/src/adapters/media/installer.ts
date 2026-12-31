import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refusal, type FFmpegStatus } from '@sanaa/contracts';
import { createOpenH264 } from './openh264/state.js';
import { binaryNames, nativeFilename, reportedVersion, verifyDistribution } from './distribution.js';
import { ownH264, pathH264 } from './h264.js';
import { installRelease } from './install-release.js';
import { runProcess, type RunProcess } from './process.js';
import { releaseArchive, type ReleaseArchivePort } from './release-archive.js';
import { hasPinnedArchive, releaseFor, type FFmpegRelease } from './release-pin.js';

const resolvePackage = createRequire(import.meta.url);
type Discovered = { ffmpeg?: string; ffprobe?: string; source?: 'package' | 'PATH'; version?: string; optionalOpenH264?: boolean; openh264Library?: string };
type InstallerOptions = { roots?: string[]; target?: string; run?: RunProcess; release?: FFmpegRelease; archive?: ReleaseArchivePort };
type Discovery = (cancel?: AbortSignal, preference?: 'package' | 'PATH') => Promise<Discovered>;

function packageRoots() {
  const staged = fileURLToPath(new URL('./ffmpeg', import.meta.url));
  try { return [staged, dirname(resolvePackage.resolve('@sanaa/ffmpeg/package.json'))]; }
  catch { return [staged]; }
}

export function createInstaller(required: { path: string; windows: boolean; root?: string }, options: InstallerOptions = {}): {
  discover: Discovery; status(includePath?: boolean): Promise<FFmpegStatus & { ffmpegPath?: string }>; install(cancel?: AbortSignal): Promise<FFmpegStatus>; setOpenH264(enabled: boolean): Promise<FFmpegStatus>;
} {
  const target = options.target ?? process.platform + '-' + process.arch;
  const run = options.run ?? runProcess;
  const release = options.release ?? releaseFor(target);
  const plan = required.root && hasPinnedArchive(release)
    ? { release, destination: join(required.root, 'ffmpeg-' + target + '-' + release.sha256) } : undefined;
  const roots = [...(options.roots ?? packageRoots())];
  if (plan) roots.push(plan.destination);
  const verification = { target, windows: required.windows, run };
  const discover = createDiscovery({ ...verification, roots, dirs: required.path.split(delimiter).filter(isAbsolute) });
  const codec = required.root ? createOpenH264(required.root) : undefined;
  const openh264For = (found: Discovered) => found.optionalOpenH264 ? codec : undefined;
  const find: Discovery = async (signal, preference) => {
    const found = await discover(signal, preference);
    const openh264Library = (await openh264For(found)?.selection(signal))?.path;
    return openh264Library ? { ...found, openh264Library } : found;
  };
  const platform = target.slice(0, target.indexOf('-'));
  const report = async (found: Discovered, signal?: AbortSignal) => {
    const status = await describe(found, { run, downloadable: !!plan, signal });
    if (!status.ready) return status;
    return { ...status, ...await work(found, { platform, run, discover, signal, codec: openh264For(found) }) };
  };
  return {
    discover: find,
    async status(includePath) {
      const found = await discover();
      const status = await report(found);
      return includePath && found.source === 'package' ? { ...status, ffmpegPath: found.ffmpeg } : status;
    },
    async install(cancel) {
      const signal = withTimeout(300_000, cancel);
      const found = await installedPair(await discover(signal), { plan, verification, options, release, signal });
      // The optional download gets its own timeout. Its failure must leave the installed tools usable.
      await openh264For(found)?.install(cancel ?? new AbortController().signal);
      return report(found, cancel);
    },
    async setOpenH264(enabled) {
      const found = await discover();
      const control = openh264For(found);
      if (!control) throw new Refusal('unavailable', 'This FFmpeg does not support the optional Cisco OpenH264 binary.');
      await control.setEnabled(enabled);
      return report(found);
    },
  };
}

type InstallPlan = Pick<Parameters<typeof installRelease>[0], 'destination' | 'release'>;
async function installedPair(found: Discovered, required: { plan?: InstallPlan; verification: {
  target: string; windows: boolean; run: RunProcess;
}; options: InstallerOptions; release?: FFmpegRelease; signal: AbortSignal }): Promise<Discovered> {
  const { plan, verification, options, release, signal } = required;
  signal.throwIfAborted();
  // A pair found on PATH does not replace Studio's own build: some jobs may start only the verified package.
  if (found.ffmpeg && found.ffprobe && (found.source === 'package' || !plan)) return found;
  if (!plan) throw unavailable(release);
  return installRelease({ ...plan, ...verification, archivePort: options.archive ?? releaseArchive, signal });
}

function createDiscovery(required: Omit<Parameters<typeof verifyDistribution>[0], 'root' | 'signal'> & {
  roots: string[]; dirs: string[];
}): Discovery {
  const { roots, dirs, ...verification } = required;
  return async (cancel, preference) => {
    const signal = withTimeout(25_000, cancel);
    signal.throwIfAborted();
    for (const root of preference === 'PATH' ? [] : roots) {
      const found = await verifyDistribution({ ...verification, root, signal }).catch(() => undefined);
      signal.throwIfAborted();
      if (found) return found;
    }
    if (preference === 'package') return {};
    const [ffmpeg, ffprobe] = await Promise.all(binaryNames.map(name => executable(dirs, nativeFilename(name, verification.windows))));
    return { ffmpeg, ffprobe, source: ffmpeg && ffprobe ? 'PATH' : undefined };
  };
}

function withTimeout(ms: number, cancel?: AbortSignal) {
  const timeout = AbortSignal.timeout(ms);
  return cancel ? AbortSignal.any([cancel, timeout]) : timeout;
}

async function describe(found: Discovered, options: { run: RunProcess; downloadable: boolean; signal?: AbortSignal }): Promise<FFmpegStatus> {
  const { run, downloadable, signal } = options;
  const missing = binaryNames.filter(name => !found[name]);
  const version = found.version ?? (found.ffmpeg && await pathVersion(found.ffmpeg, run, signal));
  signal?.throwIfAborted();
  return { ready: missing.length === 0, missing, installerAvailable: downloadable || found.source === 'package', source: found.source, version };
}

/** Mirrors the choice each job makes: MP4 takes Studio's own H.264 encoder, else a compatible encoder on PATH; a proxy only ever ours. */
async function work(found: Discovered, required: { platform: string; run: RunProcess; discover: Discovery; signal?: AbortSignal; codec?: ReturnType<typeof createOpenH264> }) {
  const { platform, run, discover } = required;
  const signal = withTimeout(25_000, required.signal);
  const packaged = found.source === 'package';
  const codec = await required.codec?.selection(signal);
  const own = packaged && await ownH264({ run, ffmpeg: found.ffmpeg!, signal, openh264Library: codec?.path }, platform);
  return { ...await availableWork(found, { discover, run, signal, packaged, own }),
    ...(codec ? { openh264: codecStatus(codec.state, own) } : {}) };
}

async function availableWork(found: Discovered, { discover, run, signal, packaged, own }: {
  discover: Discovery; run: RunProcess; signal: AbortSignal; packaged: boolean; own: boolean;
}) {
  const computer = !own && await computerH264(packaged ? await discover(signal, 'PATH') : found, { run, signal });
  const able = { encode: own || computer, proxy: own, silence: packaged };
  const unavailable = (['encode', 'proxy', 'silence'] as const).filter(kind => !able[kind]);
  return {
    ...(packaged && computer ? { mp4: 'computer' as const } : {}),
    ...(unavailable.length ? { unavailable } : {}),
  };
}

function codecStatus(state: Awaited<ReturnType<ReturnType<typeof createOpenH264>['state']>>, usable: boolean) {
  const { enabled, installed, message } = state;
  return { enabled, installed, usable,
    message: message ?? (enabled && installed && !usable ? 'FFmpeg could not start the Cisco OpenH264 encoder.' : undefined) };
}

async function computerH264(found: Discovered, { run, signal }: { run: RunProcess; signal: AbortSignal }) {
  if (found.source !== 'PATH' || !found.ffmpeg) return false;
  return pathH264({ run, ffmpeg: found.ffmpeg, signal }).then(Boolean)
    .catch(() => { signal.throwIfAborted(); return false; });
}

function unavailable(release: FFmpegRelease | undefined) {
  if (release?.state === 'not-yet-published') {
    return new Refusal('unavailable', 'No verified FFmpeg package is installed and the pinned FFmpeg release is not yet published for this Mac.');
  }
  return new Refusal('unavailable', 'No verified FFmpeg package is installed. Build @sanaa/ffmpeg or install FFmpeg and ffprobe on PATH, then recheck.');
}

async function executable(dirs: string[], filename: string) {
  for (const directory of dirs) {
    const candidate = join(directory, filename);
    try {
      if (!(await stat(candidate)).isFile()) continue;
      await access(candidate, constants.X_OK);
      return candidate;
    } catch { /* An absent, non-file or non-executable candidate does not shadow the next absolute PATH entry. */ }
  }
  return undefined;
}

async function pathVersion(command: string, run: RunProcess, cancel?: AbortSignal) {
  try {
    const output = await run({ command, args: ['-version'], signal: withTimeout(5000, cancel), timeout: 5000 });
    return reportedVersion('ffmpeg', output);
  } catch { return undefined; }
}
