import { spawn, type ChildProcess } from 'node:child_process';
import { Refusal } from '@sanaa/contracts';

export type RunProcess = typeof runProcess;

export function runProcess(required: { command: string; args: string[]; signal: AbortSignal; timeout: number }, options: { output?(chunk: string): void } = {}) {
  required.signal.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const child = spawn(required.command, required.args, {
      stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, shell: false,
      env: { PATH: '', LANG: 'C', LC_ALL: 'C' },
    });
    let fault: unknown;
    let stdout = '';
    let force: NodeJS.Timeout | undefined;
    const stop = (error: unknown) => {
      if (fault) return;
      fault = error;
      child.kill('SIGTERM');
      force = setTimeout(() => hardStop(child), 1500);
      force.unref();
    };
    const abort = () => stop(required.signal.reason);
    required.signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => stop(new Refusal('unavailable', 'FFmpeg timed out. Try a shorter clip.')), required.timeout);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (options.output) return options.output(chunk);
      stdout += chunk;
      if (stdout.length > 262_144) stop(new Refusal('invalid_input', 'The media probe produced too much metadata.'));
    });
    child.once('error', error => { fault ??= error; });
    child.once('close', code => {
      clearTimeout(timer);
      clearTimeout(force);
      required.signal.removeEventListener('abort', abort);
      if (fault) reject(fault);
      else if (code !== 0) reject(new Refusal('invalid_input', 'FFmpeg could not process this clip. Check its format and encoder support.'));
      else resolve(stdout);
    });
    if (required.signal.aborted) abort();
  });
}

function hardStop(child: ChildProcess) {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}
