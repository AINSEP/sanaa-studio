import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refusal, type FFmpegStatus } from '@sanaa/contracts';
import { binaryNames, nativeFilename, reportedVersion, verifyDistribution } from './distribution.js';
import { ownH264, pathH264 } from './h264.js';
import { installRelease } from './install-release.js';
import { runProcess, type RunProcess } from './process.js';
import { releaseArchive, type ReleaseArchivePort } from './release-archive.js';
import { hasPinnedArchive, releaseFor, type FFmpegRelease } from './release-pin.js';

const resolvePackage = createRequire(import.meta.url);
type Discovered = { ffmpeg?: string; ffprobe?: string; source?: 'package' | 'PATH'; version?: string };
type InstallerOptions = { roots?: string[]; target?: string; run?: RunProcess; release?: FFmpegRelease; archive?: ReleaseArchivePort };
type Discovery = (cancel?: AbortSignal, preference?: 'package' | 'PATH') => Promise<Discovered>;

function packageRoots() {
  const staged = fileURLToPath(new URL('./ffmpeg', import.meta.url));
  try { return [staged, dirname(resolvePackage.resolve('@sanaa/ffmpeg/package.json'))]; }
  catch { return [staged]; }
}

export function createInstaller(required: { path: string; windows: boolean; root?: string }, options: InstallerOptions = {}): {
  discover: Discovery; status(): Promise<FFmpegStatus>; install(cancel?: AbortSignal): Promise<FFmpegStatus>;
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
  const report = async (found: Discovered, downloadable: boolean, signal?: AbortSignal) => {
    const status = await describe(found, { run, downloadable, signal });
    const platform = target.slice(0, target.indexOf('-'));
    return status.ready ? { ...status, ...await work(found, { platform, run, discover, signal }) } : status;
  };
  return {
    discover,
    status: async () => report(await discover(), !!plan),
    async install(cancel) {
      const signal = withTimeout(300_000, cancel);
      const found = await discover(signal);
      signal.throwIfAborted();
      // A pair found on PATH does not replace Studio's own build: some jobs may start only the verified package.
      if (found.ffmpeg && found.ffprobe && (found.source === 'package' || !plan)) return report(found, !!plan, signal);
      if (!plan) throw unavailable(release);
      const verified = await installRelease({ ...plan, ...verification, archivePort: options.archive ?? releaseArchive, signal });
      return report(verified, true, signal);
    },
  };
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
async function work(found: Discovered, required: { platform: string; run: RunProcess; discover: Discovery; signal?: AbortSignal }) {
  const { platform, run, discover } = required;
  const signal = withTimeout(25_000, required.signal);
  const packaged = found.source === 'package';
  const own = packaged && await ownH264({ run, ffmpeg: found.ffmpeg!, signal }, platform);
  const computer = !own && await computerH264(packaged ? await discover(signal, 'PATH') : found, { run, signal });
  const able = { encode: own || computer, proxy: own, silence: packaged };
  const unavailable = (['encode', 'proxy', 'silence'] as const).filter(kind => !able[kind]);
  return {
    ...(packaged && computer ? { mp4: 'computer' as const } : {}),
    ...(unavailable.length ? { unavailable } : {}),
  };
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
