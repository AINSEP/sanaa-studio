import { realpath } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Refusal } from '@sanaa/contracts';
import { ProgramFailure, runProgram, type ProgramRequest } from '../process.js';
import type { Launch, Sandbox, SandboxScope } from './sandbox.js';
import { resolveStagingScope } from './staging-scope.js';

export type ProbeProcess = (request: ProgramRequest) => Promise<string>;
type Options = { label?: string; work?: string; install?: string; programFileOnly?: boolean; probeProcess?: ProbeProcess };

const launcher = '/usr/bin/bwrap';
const helper = fileURLToPath(new URL(import.meta.url.endsWith('/server.mjs') ? './sanaa-lockdown' : '../../../dist/sanaa-lockdown', import.meta.url));
const inside = '/sanaa-lockdown';
const marker = 'sanaa-probe-confined';
const runtime = [
  '/lib/x86_64-linux-gnu', '/usr/lib/x86_64-linux-gnu', '/lib64/ld-linux-x86-64.so.2',
  '/usr/lib/locale', '/usr/share/locale', '/usr/share/fonts', '/etc/fonts', '/usr/share/zoneinfo', '/etc/localtime',
].flatMap(path => ['--ro-bind-try', path, path]);

function bubblewrap(engine: Launch, mounts: string[], writable: readonly string[]): Launch {
  return {
    command: launcher,
    args: [
      '--unshare-all', '--unshare-user', '--new-session', '--die-with-parent',
      '--cap-drop', 'ALL', '--cap-add', 'CAP_SYS_ADMIN', '--cap-add', 'CAP_SETPCAP',
      ...runtime, '--ro-bind', helper, inside, ...mounts, '--remount-ro', '/',
      '--', inside, ...writable, '--', engine.command, ...engine.args,
    ],
  };
}

/** Exercise the actual privilege drop, exec handshake and second-exec denial. */
async function probe(run: ProbeProcess): Promise<string | undefined> {
  try {
    const output = await run({
      ...bubblewrap({ command: inside, args: ['--probe'] }, [], []),
      cwd: '/', signal: new AbortController().signal, timeout: 5000, label: 'Bubblewrap probe',
      maxStdout: 1024, refuses: () => false,
      messages: { timeout: 'the probe timed out', overflow: 'the probe printed too much output', refused: 'the probe command failed' },
    });
    return output === marker ? undefined : 'the probe did not confirm filesystem isolation.';
  } catch (error) {
    return probeFailure(error);
  }
}

function probeFailure(error: unknown): string {
  if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return 'bwrap was not found at ' + launcher + '.';
  if ((error as NodeJS.ErrnoException | undefined)?.code === 'EACCES') return 'bwrap could not be executed (permission denied).';
  if (error instanceof ProgramFailure) {
    if (/namespace/i.test(error.stderr)) return 'namespace creation failed: ' + error.stderr.trim();
    return error.stderr.trim() || error.message;
  }
  return error instanceof Error ? error.message : 'the probe could not start.';
}

async function engineMount(program: string, options: Options) {
  if (!options.install || options.programFileOnly) return { source: program, target: '/engine/program', command: '/engine/program' };
  const source = await realpath(options.install);
  const offset = relative(source, program);
  if (source === '/' || !offset || offset.startsWith('..')) throw new Refusal('unavailable', 'Invalid engine installation.');
  return { source, target: '/engine', command: join('/engine', offset) };
}

function jobMounts({ staging, writable }: SandboxScope): string[] {
  if (!staging) return [];
  if (/^\/(engine|sanaa-lockdown|usr|lib64|lib|etc|dev|proc)(\/|$)/.test(staging)) {
    throw new Refusal('unavailable', 'The staging folder overlaps a sandbox runtime path.');
  }
  const reads = writable.includes(staging) ? [] : ['--ro-bind', staging, staging];
  return [...reads, ...writable.flatMap(path => ['--bind', path, path])];
}

async function wrap(launch: Launch, scope: SandboxScope, options: Options): Promise<Launch> {
  const program = await realpath(launch.command);
  const engine = await engineMount(program, options);
  const mounts = ['--ro-bind', engine.source, engine.target, ...jobMounts(scope)];
  return bubblewrap({ ...launch, command: engine.command }, mounts, scope.writable);
}

function setupFailure(error: unknown) {
  if (error instanceof ProgramFailure) return /^(bwrap|sanaa-lockdown):/m.test(error.stderr);
  return (error as NodeJS.ErrnoException | undefined)?.syscall === 'spawn ' + launcher;
}

export function linuxSandbox(options: Options): Sandbox {
  const unavailable = (reason: string) => new Refusal('unavailable',
    (options.label ?? 'The engine') + ' requires a Linux sandbox. Bubblewrap probe: ' + reason);
  const ready = async () => {
    const reason = await probe(options.probeProcess ?? runProgram);
    if (reason !== undefined) throw unavailable(reason);
  };
  return {
    ready,
    async wrap(launch, scope) {
      const resolved = await resolveStagingScope({ ...scope, work: options.work });
      await ready();
      try { return await wrap(launch, resolved, options); }
      catch (error) {
        if (error instanceof Refusal) throw error;
        throw unavailable('the engine mount could not be resolved.');
      }
    },
    refusal: error => setupFailure(error) ? unavailable(probeFailure(error)) : undefined,
  };
}
