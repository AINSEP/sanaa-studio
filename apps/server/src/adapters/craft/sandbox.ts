import { constants } from 'node:fs';
import { access, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, relative, sep } from 'node:path';
import { Refusal, type CraftSandboxPolicy } from '@sanaa/contracts';
import { ProgramFailure } from '../process.js';

/** Where one sandboxed launch may read and write. Every path is absolute and chosen by Sanaa, never by a caller. */
export type SandboxScope = {
  /** The host-created job root under Sanaa's work directory. Version checks omit it. */
  staging?: string;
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
  ready?(): Promise<void>;
  wrap(launch: Launch, scope: SandboxScope): Promise<Launch>;
  refusal(error: unknown): Refusal | undefined;
};

/** The macOS sandbox launcher; an absolute path, because the runner's `PATH` is empty. */
export const sandboxExec = '/usr/bin/sandbox-exec';

function unavailable(label: string) {
  return label + ' runs only inside the macOS sandbox, and this Mac could not start it, so the edit did not run. '
    + 'Restart Sanaa; if it keeps happening, Sanaa cannot run ' + label + ' commands on this Mac.';
}

/**
 * The sandbox for this platform. macOS uses Seatbelt through `sandbox-exec`; a job is refused, never run unconfined,
 * when it is missing or refuses to start. The staging-only policy also refuses on other platforms.
 */
type SandboxOptions = { label?: string; policy?: CraftSandboxPolicy; programFileOnly?: boolean; work?: string };

export function platformSandbox(options: SandboxOptions & { platform?: NodeJS.Platform; hidden?: readonly string[] } = {}): Sandbox {
  if ((options.platform ?? process.platform) === 'darwin') return macSandbox({ ...options, hidden: options.hidden ?? [] });
  if (options.policy === 'staging-only') {
    const ready = async (): Promise<never> => { throw new Refusal('unavailable', (options.label ?? 'The engine') + ' requires the macOS sandbox, which is unavailable on this platform.'); };
    return { ready, wrap: ready, refusal: () => undefined };
  }
  return unconfined();
}

/** Pass through the launch on platforms where only the process guards are available. */
export function unconfined(): Sandbox {
  return { wrap: launch => Promise.resolve(launch), refusal: () => undefined };
}

/**
 * Seatbelt through `/usr/bin/sandbox-exec -p <profile> <engine> …`. The profile is built from Sanaa's own paths:
 * real paths of the home folder, of `hidden` (Sanaa's data folder, when it is outside home), of the engine's install
 * folder and of the job's folders. `launcher` is replaceable for tests.
 */
export function macSandbox(options: SandboxOptions & { hidden: readonly string[]; launcher?: string; home?: string }): Sandbox {
  const launcher = options.launcher ?? sandboxExec;
  const message = unavailable(options.label ?? 'The engine');
  const ready = async () => {
    try { await access(launcher, constants.X_OK); }
    catch { throw new Refusal('unavailable', message); }
  };
  return {
    ready,
    async wrap(launch, scope) {
      await ready();
      const program = await realpath(launch.command);
      const profile = macProfile(await profilePaths({ program, options, scope }));
      return { command: launcher, args: ['-p', profile, program, ...launch.args] };
    },
    refusal(error) {
      return error instanceof ProgramFailure && /^sandbox-exec:|sandbox_apply|sandbox_init/m.test(error.stderr) ? new Refusal('unavailable', message) : undefined;
    },
  };
}

async function profilePaths({ program, options, scope }: {
  program: string; options: SandboxOptions & { hidden: readonly string[]; home?: string }; scope: SandboxScope;
}): Promise<ProfilePaths> {
  const resolve = (path: string) => realpath(path).catch(() => path);
  const home = options.home ?? homedir();
  const readable = await Promise.all(scope.readable.map(resolve));
  if (!options.policy && !options.programFileOnly) readable.unshift(dirname(program));
  return {
    program, home: await resolve(home), hidden: await Promise.all(options.hidden.map(resolve)),
    readable, writable: await Promise.all(scope.writable.map(resolve)),
    policy: options.policy, programFileOnly: options.programFileOnly,
    staging: scope.staging && await realpath(scope.staging), work: options.work && await resolve(options.work),
  };
}

/**
 * Folders whose files no job reads, besides home and Sanaa's data folder: every user's home, other apps' per-user
 * temporary files and caches, the shared temporary folder and mounted volumes. Real paths, as Seatbelt matches them.
 */
const hiddenRoots = ['/Users', '/private/var/folders', '/private/tmp', '/Volumes'] as const;

// Apple frameworks and dyld, including the OS libraries mounted from a Cryptex on newer macOS versions.
const systemReadFolders = [
  '/System/Library', '/usr/lib', '/private/var/db/dyld', '/System/Cryptexes/OS', '/System/Volumes/Preboot/Cryptexes/OS',
  // Shared fonts and color profiles, ICU, locale data and time zone data.
  '/Library/Fonts', '/Library/ColorSync', '/usr/share/icu', '/usr/share/locale', '/usr/share/zoneinfo', '/private/var/db/timezone',
];
const writeDevices = ['/dev/null', '/dev/zero', '/dev/dtracehelper'];
// dyld reads the root folder entry before any program starts, and /var, /tmp and /etc are links into /private
// that a path must pass through. Each is an exact literal, so nothing below them becomes readable.
const systemReadFiles = ['/', '/var', '/tmp', '/etc', ...writeDevices, '/dev/random', '/dev/urandom', '/private/etc/localtime'];

/** The paths one profile is built from; every one must be absolute. */
export type ProfilePaths = SandboxScope & {
  program: string; home: string; hidden: readonly string[]; policy?: CraftSandboxPolicy; work?: string; programFileOnly?: boolean;
};

/**
 * Seatbelt denies file reads by default. The engine may read its executable, scoped job and install folders, and
 * system runtime files. Exact metadata reads let it resolve the parent folders. Later rules win, so the home and
 * data folders stay private even if they overlap a system read folder, with exceptions for the engine and job.
 */
export function macProfile(paths: ProfilePaths) {
  const hidden = [paths.home, ...paths.hidden, ...hiddenRoots];
  const protectedParents = new Set([...hidden, ...ancestors(hidden)].map(volumePath));
  const readable = readFolders(paths, protectedParents);
  const metadata = ancestors([paths.program, ...readable, ...paths.writable, ...systemReadFolders, ...systemReadFiles]);
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(deny file-write*)',
    // `--version` has no writable folder, so only the devices are allowed.
    rule('allow file-write*', filters('subpath', paths.writable), filters('literal', writeDevices)),
    '(deny file-read*)',
    rule('allow file-read*', filters('subpath', systemReadFolders), filters('literal', systemReadFiles)),
    rule('deny file-read*', filters('subpath', hidden)),
    rule('allow file-read*', filters('subpath', readable), filters('literal', [paths.program])),
    rule('allow file-read-metadata', filters('literal', metadata)),
    '(deny process-exec*)',
    '(allow process-exec (literal ' + literal(paths.program) + '))',
  ].join('\n');
}

function readFolders(paths: ProfilePaths, protectedParents: Set<string>): string[] {
  const install = paths.policy === 'staging-only' && !paths.programFileOnly ? [dirname(paths.program)] : [];
  const scoped = paths.policy === 'staging-only' ? stagingReads(paths) : paths.readable;
  return [...new Set([...install, ...scoped])].filter(path => !protectedParents.has(volumePath(path)));
}

function stagingReads({ staging, work, readable, writable }: ProfilePaths): string[] {
  if (staging && (!work || !inside(work, staging) || volumePath(work) === volumePath(staging))) {
    throw new Refusal('unavailable', 'The sandbox staging folder is outside Sanaa’s work directory.');
  }
  if ([...readable, ...writable].some(path => !staging || !inside(staging, path))) {
    throw new Refusal('unavailable', 'The sandbox scope includes a path outside the job’s staging folder.');
  }
  return staging ? [staging] : [];
}

function inside(root: string, path: string): boolean {
  if (!isAbsolute(root) || !isAbsolute(path)) return false;
  const offset = relative(volumePath(root), volumePath(path));
  return !isAbsolute(offset) && offset !== '..' && !offset.startsWith('..' + sep);
}

function rule(operation: string, ...clauses: string[]) {
  return '(' + [operation, ...clauses].filter(Boolean).join(' ') + ')';
}

function filters(kind: 'subpath' | 'literal', paths: readonly string[]) {
  return paths.map(path => '(' + kind + ' ' + literal(path) + ')').join(' ');
}

/** Treat the Data volume's two mount paths alike when ruling out a broad install folder. */
function volumePath(path: string) {
  return path.toLowerCase().replace(/^\/system\/volumes\/data(?=\/|$)/, '') || '/';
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
