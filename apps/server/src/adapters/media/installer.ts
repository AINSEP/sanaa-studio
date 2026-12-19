import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refusal } from '@sanaa/contracts';
import { binaryNames, nativeFilename, reportedVersion, verifyDistribution } from './distribution.js';
import { runProcess, type RunProcess } from './process.js';

const resolvePackage = createRequire(import.meta.url);
type Discovered = { ffmpeg?: string; ffprobe?: string; source?: 'package' | 'PATH'; version?: string };

function packageRoots() {
  const staged = fileURLToPath(new URL('./ffmpeg', import.meta.url));
  try { return [staged, dirname(resolvePackage.resolve('@sanaa/ffmpeg/package.json'))]; }
  catch { return [staged]; }
}

export function createInstaller(required: { path: string; windows: boolean }, options: {
  roots?: string[]; target?: string; run?: RunProcess;
} = {}) {
  const roots = options.roots ?? packageRoots();
  const run = options.run ?? runProcess;
  const target = options.target ?? process.platform + '-' + process.arch;
  const dirs = required.path.split(delimiter).filter(isAbsolute);
  const discover = async (cancel?: AbortSignal, preference?: 'package' | 'PATH'): Promise<Discovered> => {
    const timeout = AbortSignal.timeout(25_000);
    const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
    for (const root of preference === 'PATH' ? [] : roots) {
      const found = await verifyDistribution({ root, target, windows: required.windows, run, signal }).catch(() => undefined);
      signal.throwIfAborted();
      if (found) return found;
    }
    if (preference === 'package') return {};
    const [ffmpeg, ffprobe] = await Promise.all(binaryNames.map(name => executable(dirs, nativeFilename(name, required.windows))));
    return { ffmpeg, ffprobe, source: ffmpeg && ffprobe ? 'PATH' : undefined };
  };
  const status = async () => {
    const found = await discover();
    const missing = binaryNames.filter(name => !found[name]);
    const version = found.version ?? (found.ffmpeg && await pathVersion(found.ffmpeg, run));
    return { ready: missing.length === 0, missing, installerAvailable: found.source === 'package', source: found.source, version };
  };
  return {
    discover, status,
    async install() {
      const current = await status();
      if (current.ready) return current;
      throw new Refusal('unavailable', 'No verified FFmpeg package is installed. Build @sanaa/ffmpeg or install FFmpeg and ffprobe on PATH, then recheck.');
    },
  };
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

async function pathVersion(command: string, run: RunProcess) {
  try {
    const output = await run({ command, args: ['-version'], signal: AbortSignal.timeout(5000), timeout: 5000 });
    return reportedVersion('ffmpeg', output);
  } catch { return undefined; }
}
