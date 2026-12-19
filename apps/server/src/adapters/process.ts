import { spawn, type ChildProcess } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { Refusal } from '@sanaa/contracts';

/** One launch of a separately installed program. Sanaa chooses every argument; nothing is parsed by a shell. */
export type ProgramRequest = {
  /** Absolute path of the program. */
  command: string;
  args: readonly string[];
  signal: AbortSignal;
  /** Milliseconds before the program is stopped. */
  timeout: number;
  /** The program's name in incident logs. */
  label: string;
  /** The most stdout bytes accepted, whether streamed or buffered. */
  maxStdout: number;
  /** Owner-facing messages: `timeout` and `overflow` stop the program, `refused` explains a non-zero exit it chose. */
  messages: { timeout: string; overflow: string; refused: string };
  /** Whether a non-zero exit means the program refused its input, judged from its stderr tail. Defaults to every exit. */
  refuses?(stderr: string): boolean;
  /** Variables added to the minimal locale-only environment. */
  env?: Readonly<Record<string, string>>;
  /** Receives stdout text as it arrives; the resolved value is then empty. */
  output?(chunk: string): void;
  /** Working directory; Sanaa's own when absent. */
  cwd?: string;
  /**
   * Makes the launch interactive: stdin becomes a pipe handed to this callback once, right after the launch. Writes
   * after the program exits are dropped. Every other guarantee is unchanged, so `timeout` bounds the whole session.
   */
  input?(stdin: ProgramInput): void;
  /** Receives the program's process ID right after a successful launch; on POSIX it is also its process group ID. */
  started?(pid: number): void;
};

/** The write side of an interactive launch. */
export type ProgramInput = { write(text: string): void; end(): void };

/** Thrown for a crash, a signal or an unexpected exit; the stderr tail is for incident logs only. */
export class ProgramFailure extends Error {
  constructor(message: string, readonly stderr: string) { super(message); this.name = 'ProgramFailure'; }
}

const graceMs = 1500;
/** How long a leftover group member may hold the pipes after the program exits before they are closed. */
const drainMs = 2000;
const stderrBytes = 8192;
const posix = process.platform !== 'win32';

/**
 * Run a program with an argument array, no shell and an empty `PATH`, and resolve with its stdout. Timeouts and too
 * much output stop it with a `Refusal`; an abort stops it with the signal's reason. A refused input (see `refuses`)
 * rejects with a `Refusal`; a crash, a signal or a failed launch rejects with a plain error so it is recorded as an
 * incident. On POSIX the program leads its own process group: stopping sends SIGTERM and then SIGKILL to the whole
 * group, and settling after a stop sends SIGKILL to the group again, so a member that ignored SIGTERM cannot outlive
 * the program. If a member still holds the pipes 2 s after the program exits, the pipes are closed, the program's own
 * exit decides the result and the group is killed. On Windows only the program itself is stopped; there is no tree
 * kill. The promise settles only after the program has exited, so callers may remove its files right away.
 */
export function runProgram(request: ProgramRequest) {
  return new Promise<string>((resolve, reject) => {
    if (request.signal.aborted) { reject(request.signal.reason); return; }
    const child = launch(request);
    const state = { stopped: false, settled: false, exited: false, leftover: false, fault: undefined as unknown, timers: [] as NodeJS.Timeout[] };
    const later = (ms: number, action: () => void) => { state.timers.push(setTimeout(action, ms)); };
    const stdout = collectStdout(request, error => stop(error));
    let stderr = Buffer.alloc(0);
    const release = () => { child.stdin?.destroy(); child.stdout.destroy(); child.stderr.destroy(); };
    const stop = (error: unknown) => {
      if (state.stopped || state.settled) return;
      state.stopped = true;
      state.fault = error;
      signalGroup(child, 'SIGTERM');
      later(graceMs, () => signalGroup(child, 'SIGKILL'));
      if (state.exited) release();
    };
    const abort = () => stop(request.signal.reason);
    request.signal.addEventListener('abort', abort, { once: true });
    later(request.timeout, () => stop(new Refusal('unavailable', request.messages.timeout)));
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (state.settled) return;
      state.settled = true;
      for (const timer of state.timers) clearTimeout(timer);
      request.signal.removeEventListener('abort', abort);
      // The group outlives its leader, so this still reaches members that ignored SIGTERM or kept the pipes open.
      if (state.stopped || state.leftover) signalGroup(child, 'SIGKILL');
      const failure = state.stopped ? state.fault : exitFailure({ request, code, signal, stderr: stderr.toString('utf8') });
      if (failure === undefined && !state.stopped) {
        try { resolve(stdout.text()); } catch (error) { reject(error); }
      } else reject(failure);
    };
    child.stdout.on('data', stdout.push);
    child.stderr.on('data', (chunk: Buffer) => { stderr = tail(stderr, chunk); });
    child.once('exit', () => {
      state.exited = true;
      if (state.stopped) release();
      else later(drainMs, () => { state.leftover = true; release(); });
    });
    child.once('error', error => {
      if (child.pid === undefined) { state.stopped = true; state.fault = error; finish(null, null); }
      else stop(error);
    });
    child.once('close', finish);
    announce(request, child, stop);
    if (request.signal.aborted) abort();
  });
}

/** Spawn with stdout and stderr piped, and stdin piped only for an interactive launch. */
function launch(request: ProgramRequest) {
  const options = { windowsHide: true, shell: false, detached: posix, cwd: request.cwd, env: { PATH: '', LANG: 'C', LC_ALL: 'C', ...request.env } };
  return request.input
    ? spawn(request.command, [...request.args], { ...options, stdio: ['pipe', 'pipe', 'pipe'] })
    : spawn(request.command, [...request.args], { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** A stdin writer that ignores a closed pipe: a program that exits early is judged by its exit, not by EPIPE. */
function programInput(child: ChildProcess): ProgramInput {
  const stdin = child.stdin;
  stdin?.on('error', () => { /* The program closed its input; its exit decides the result. */ });
  const open = () => Boolean(stdin && !stdin.destroyed && stdin.writable);
  return {
    write: text => { if (open()) stdin?.write(text); },
    end: () => { if (open()) stdin?.end(); },
  };
}

/** Hands the launch to its callbacks; one that throws stops the program with that same failure instead of leaking it. */
function announce(request: ProgramRequest, child: ChildProcess, stop: (error: unknown) => void) {
  try {
    if (request.input) request.input(programInput(child));
    if (child.pid !== undefined) request.started?.(child.pid);
  } catch (error) {
    stop(error);
  }
}

/** Count stdout bytes against the cap whether the caller streams or buffers it, decoding UTF-8 across chunk edges. */
function collectStdout(request: ProgramRequest, overflow: (error: unknown) => void) {
  const decoder = new StringDecoder('utf8');
  let bytes = 0;
  let text = '';
  let full = false;
  return {
    push(chunk: Buffer) {
      if (full) return;
      bytes += chunk.length;
      if (bytes > request.maxStdout) { full = true; overflow(new Refusal('invalid_input', request.messages.overflow)); return; }
      const value = decoder.write(chunk);
      if (request.output) { if (value) try { request.output(value); } catch (error) { overflow(error); } } else text += value;
    },
    text() {
      const rest = decoder.end();
      if (request.output) { if (rest) request.output(rest); return ''; }
      return text + rest;
    },
  };
}

function exitFailure(input: { request: ProgramRequest; code: number | null; signal: NodeJS.Signals | null; stderr: string }) {
  const { request, code, signal, stderr } = input;
  if (code === 0) return undefined;
  if (code === null || signal) return new ProgramFailure(request.label + ' stopped with ' + (signal ?? 'no exit code') + '.', stderr);
  if ((request.refuses ?? (() => true))(stderr)) return new Refusal('invalid_input', request.messages.refused);
  return new ProgramFailure(request.label + ' exited with code ' + code + '.', stderr);
}

function tail(current: Buffer, chunk: Buffer) {
  const joined = Buffer.concat([current, chunk]);
  return joined.length > stderrBytes ? joined.subarray(joined.length - stderrBytes) : joined;
}

function signalGroup(child: ChildProcess, signal: NodeJS.Signals) {
  if (child.pid === undefined) return;
  try {
    if (posix) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch { /* The group has already exited. */ }
}
