import { spawn, spawnSync } from 'node:child_process';

export const has = command => !spawnSync('/bin/sh', ['-c', 'command -v "$1"', 'sh', command], { stdio: 'ignore' }).status;
export const env = { PATH: process.env.PATH, LANG: 'C', LC_ALL: 'C' };

export function run(command, args, { cwd, timeout = 60_000, capture = false, environment = env, limit = 256 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: environment, detached: true, stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] });
    let output = '', fault, force;
    const kill = signal => { if (child.pid) { try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; } } };
    function stop(reason) {
      if (fault) return;
      fault = new Error(command + ': ' + reason);
      kill('SIGTERM');
      force = setTimeout(() => kill('SIGKILL'), 2500);
    }
    const interrupt = () => stop('build interrupted');
    const timer = setTimeout(() => stop('timed out'), timeout);
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    child.stdout?.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (output.length > limit) stop('unexpected output size');
    });
    child.once('error', error => { fault ??= error; });
    child.once('close', code => {
      clearTimeout(timer);
      clearTimeout(force);
      for (const signal of ['SIGINT', 'SIGTERM']) process.removeListener(signal, interrupt);
      if (fault || code !== 0) reject(fault ?? new Error(command + ' exited with ' + code));
      else resolve(output);
    });
  });
}
