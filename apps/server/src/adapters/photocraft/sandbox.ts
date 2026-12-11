import { constants } from 'node:fs';
import { access, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute } from 'node:path';
import { Refusal } from '@sanaa/contracts';
import { ProgramFailure } from '../process.js';

/** Where one sandboxed launch may read and write. Every path is absolute and chosen by Sanaa, never by a caller. */
export type SandboxScope = {
  /** Folders the program may read, besides its own install folder: the job's folder. */
  readable: readonly string[];
  /** Folders the program may write: a headless job's output and home folders, a typed edit's staging, none for `--version`. */
  writable: readonly string[];
};

/** One launch, as the process runner takes it. */
export type Launch = { command: string; args: readonly string[] };

/**
 * The OS sandbox around an engine launch. `wrap` returns the launch to run instead, or refuses as `unavailable` when
 * the sandbox cannot be used; `refusal` recognises a launch the sandbox refused to start, so it is never mistaken for
 * an engine crash. A new implementation (another platform, an XPC helper) replaces this adapter only.
 */
export type Sandbox = {
  wrap(launch: Launch, scope: SandboxScope): Promise<Launch>;
  refusal(error: unknown): Refusal | undefined;
};

/** The macOS sandbox launcher; an absolute path, because the runner's `PATH` is empty. */
export const sandboxExec = '/usr/bin/sandbox-exec';

const unavailable = 'PhotoCraft runs only inside the macOS sandbox, and this Mac could not start it, so the edit did not run. '
  + 'Restart Sanaa; if it keeps happening, Sanaa cannot run PhotoCraft commands on this Mac.';

/**
 * The sandbox for this platform. macOS uses Seatbelt through `sandbox-exec`; a job is refused, never run unconfined,
 * when it is missing or refuses to start. Other platforms have no PhotoCraft build today, so they run unconfined (see
 * `unconfined`) until one ships with its own sandbox.
 */
export function platformSandbox(options: { platform?: NodeJS.Platform; hidden?: readonly string[] } = {}): Sandbox {
  return (options.platform ?? process.platform) === 'darwin' ? macSandbox({ hidden: options.hidden ?? [] }) : unconfined();
}

/**
 * No OS sandbox. Linux and Windows have no PhotoCraft build yet; when one ships, give it a sandbox here (for example
 * bubblewrap or Landlock on Linux, an AppContainer on Windows) before it runs agent commands. Tests use it too.
 */
export function unconfined(): Sandbox {
  return { wrap: launch => Promise.resolve(launch), refusal: () => undefined };
}

/**
 * Seatbelt through `/usr/bin/sandbox-exec -p <profile> <engine> …`. The profile is built from Sanaa's own paths:
 * real paths of the home folder, of `hidden` (Sanaa's data folder, when it is outside home), of the engine's install
 * folder and of the job's folders. `launcher` is replaceable for tests.
 */
export function macSandbox(options: { hidden: readonly string[]; launcher?: string; home?: string }): Sandbox {
  const launcher = options.launcher ?? sandboxExec;
  return {
    async wrap(launch, scope) {
      try { await access(launcher, constants.X_OK); }
      catch { throw new Refusal('unavailable', unavailable); }
      const program = await realpath(launch.command);
      const real = (paths: readonly string[]) => Promise.all(paths.map(path => realpath(path).catch(() => path)));
      const profile = macProfile({
        program, home: await real([options.home ?? homedir()]).then(([home]) => home!), hidden: await real(options.hidden),
        readable: [dirname(program), ...await real(scope.readable)], writable: await real(scope.writable),
      });
      return { command: launcher, args: ['-p', profile, program, ...launch.args] };
    },
    refusal(error) {
      return error instanceof ProgramFailure && /^sandbox-exec:|sandbox_apply|sandbox_init/m.test(error.stderr) ? new Refusal('unavailable', unavailable) : undefined;
    },
  };
}

/** The paths one profile is built from; every one must be absolute. */
/**
 * Folders whose files no job reads, besides home and Sanaa's data folder: every user's home, other apps' per-user
 * temporary files and caches, the shared temporary folder and mounted volumes. Real paths, as Seatbelt matches them.
 */
export const hiddenRoots = ['/Users', '/private/var/folders', '/private/tmp', '/Volumes'] as const;

export type ProfilePaths = { program: string; home: string; hidden: readonly string[]; readable: readonly string[]; writable: readonly string[] };

/**
 * The Seatbelt profile for one engine job. Everything is allowed except:
 * - all network access, local sockets included;
 * - writes anywhere but `writable` and the null, zero and dtrace helper devices;
 * - reads under the home folder, `hidden` and `hiddenRoots`, except `readable` (the job's folder and the engine's install
 *   folder) and the metadata of their parent folders, which the engine needs to resolve its own paths;
 * - starting any program but the engine itself, which re-launches itself for some work. This also keeps it from
 *   asking `open` to start an app outside the sandbox.
 * Later rules win in Seatbelt, so each allow follows the deny it narrows. System fonts and `/Library/ColorSync` lie
 * outside home and stay readable.
 */
export function macProfile(paths: ProfilePaths) {
  const subpaths = (list: readonly string[]) => list.map(path => '(subpath ' + literal(path) + ')').join(' ');
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(deny file-write*)',
    // `--version` has no writable folder, so only the devices are allowed.
    ['(allow file-write*', subpaths(paths.writable), '(literal "/dev/null") (literal "/dev/zero") (literal "/dev/dtracehelper"))'].filter(Boolean).join(' '),
    '(deny file-read* ' + subpaths([paths.home, ...paths.hidden, ...hiddenRoots]) + ')',
    '(allow file-read* ' + subpaths(paths.readable) + ')',
    '(allow file-read-metadata ' + ancestors([...paths.readable, ...paths.writable]).map(path => '(literal ' + literal(path) + ')').join(' ') + ')',
    '(deny process-exec*)',
    '(allow process-exec (literal ' + literal(paths.program) + '))',
  ].join('\n');
}

/** Every parent folder of `paths`, each once, from the nearest up to the root. */
function ancestors(paths: readonly string[]) {
  const found = new Set<string>();
  for (const path of paths) {
    for (let parent = dirname(path); !found.has(parent); parent = dirname(parent)) {
      found.add(parent);
      if (dirname(parent) === parent) break;
    }
  }
  return [...found];
}

/**
 * A Seatbelt string literal: backslashes and double quotes are escaped, so a path cannot end the string or start an
 * expression. A path must be absolute and free of control characters, which a literal cannot carry safely.
 */
export function literal(path: string) {
  if (!isAbsolute(path) || hasControl(path)) throw new Error('A sandbox path must be absolute and have no control characters.');
  return '"' + path.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

/** Any C0 control or DEL, checked by code point so no control character sits in a regex. */
function hasControl(value: string) {
  return [...value].some(character => {
    const code = character.codePointAt(0) ?? 0;
    return code <= 0x1f || code === 0x7f;
  });
}
