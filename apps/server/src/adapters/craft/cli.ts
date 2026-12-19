import { mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { runConfined, type Confinement } from './confined.js';
import type { ProgramRequest } from '../process.js';

/**
 * Run at most `size` tasks at once; the rest wait in order. A waiter whose signal aborts leaves the queue and rejects
 * with the signal's reason without ever holding a slot.
 */
export function limiter(size: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  const slot = (signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    const leave = () => {
      waiting.splice(waiting.indexOf(enter), 1);
      reject(signal.reason);
    };
    const enter = () => {
      signal.removeEventListener('abort', leave);
      resolve();
    };
    waiting.push(enter);
    signal.addEventListener('abort', leave, { once: true });
  });
  return async <T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> => {
    signal.throwIfAborted();
    if (active >= size) await slot(signal);
    else active += 1;
    try { return await task(); }
    finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

/** Stage a source beside the result and remove both the private copy and temporary directory after the launch. */
export async function runStagedCli<T>(input: {
  output: string; sourceName: string; confinement: Confinement;
  stage(path: string): Promise<void>;
  request(source: string): ProgramRequest;
  validate(): Promise<T>;
}) {
  const staging = dirname(input.output);
  const source = join(staging, input.sourceName);
  const temporary = join(staging, 'tmp');
  try {
    await input.stage(source);
    await mkdir(temporary, { mode: 0o700 });
    const request = input.request(source);
    await runConfined({ ...request, env: { ...request.env, TMPDIR: temporary }, cwd: temporary },
      { staging, readable: [staging], writable: [staging] }, input.confinement);
    request.signal.throwIfAborted();
    return await input.validate();
  } finally {
    await Promise.all([rm(source, { force: true }), rm(temporary, { recursive: true, force: true })]);
  }
}
