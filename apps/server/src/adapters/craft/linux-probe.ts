import { Refusal } from '@sanaa/contracts';
import { ProgramFailure, runProgram, type ProgramRequest } from '../process.js';
import type { Sandbox } from './sandbox.js';
import { resolveStagingScope } from './staging-scope.js';

export type ProbeProcess = (request: ProgramRequest) => Promise<string>;

const launcher = '/usr/bin/bwrap';
const marker = 'sanaa-probe-confined';
const runtimeMounts = ['/usr', '/bin', '/lib', '/lib64'].flatMap(path => ['--ro-bind-try', path, path]);

/** Verify that the confined shell starts and cannot see the host's /dev/null. */
async function probe(run: ProbeProcess): Promise<string> {
  try {
    const output = await run({
      command: launcher,
      args: ['--unshare-all', '--new-session', '--die-with-parent', ...runtimeMounts, '--',
        '/bin/sh', '-c', 'if [ ! -e /dev/null ]; then printf %s ' + marker + '; fi'],
      cwd: '/', signal: new AbortController().signal, timeout: 5000, label: 'Bubblewrap probe',
      maxStdout: 1024, refuses: () => false,
      messages: { timeout: 'the probe timed out', overflow: 'the probe printed too much output', refused: 'the probe command failed' },
    });
    return output === marker
      ? 'the isolation probe passed, but Linux engine confinement is pending.'
      : 'the probe did not confirm filesystem isolation.';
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

/** Probe only. Every engine launch remains unavailable until the Linux backend is implemented. */
export function linuxSandbox(options: { label?: string; work?: string; probeProcess?: ProbeProcess }): Sandbox {
  const ready = async (): Promise<never> => {
    const reason = await probe(options.probeProcess ?? runProgram);
    throw new Refusal('unavailable', (options.label ?? 'The engine') + ' requires a Linux sandbox. Bubblewrap probe: ' + reason);
  };
  return {
    ready,
    async wrap(_launch, scope) {
      await resolveStagingScope({ ...scope, work: options.work });
      return ready();
    },
    refusal: () => undefined,
  };
}
