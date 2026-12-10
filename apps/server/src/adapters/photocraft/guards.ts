import { spawn } from 'node:child_process';
import { lstat, readdir } from 'node:fs/promises';
import { totalmem } from 'node:os';
import { join } from 'node:path';

/**
 * Watches one running process's memory until `signal` aborts, calling `report` with its size in bytes about every
 * `tickMs`. A watch that cannot measure stays silent; the job's timeout still bounds it.
 */
export type MemoryWatch = (pid: number, report: (bytes: number) => void, signal: AbortSignal) => void;

/** Budgets for one engine job, and how often they are checked. */
export type GuardLimits = { memoryBytes: number; diskBytes: number; tickMs: number; diskEntries: number };

const gib = 1024 ** 3;

/** One job may use a quarter of this computer's memory, but never less than 1.5 GB or more than 4 GB. */
export function memoryBudget(total = totalmem()) {
  return Math.min(4 * gib, Math.max(1.5 * gib, Math.floor(total / 4)));
}

/** The default budgets: memory from `memoryBudget`, 2 GB of files in the job's folders, checked every 250 ms. */
export function guardLimits(): GuardLimits {
  return { memoryBytes: memoryBudget(), diskBytes: 2 * gib, tickMs: 250, diskEntries: 20_000 };
}

/**
 * The memory watch for this platform. On macOS it is the process's physical footprint, the figure Activity Monitor
 * shows: unlike resident size it counts memory the system has compressed or swapped out, which is where a runaway job
 * grows. One `/usr/bin/footprint --sample` helper per job streams it about every 250 ms, cheaper than starting a
 * program per tick (`footprint -p` takes ~50 ms to start; `vmmap` and `top` take seconds). If `footprint` is missing
 * or cannot read the process, the watch falls back to resident size from `/bin/ps`, polled every tick. Neither needs
 * a native addon. The watch measures the engine process itself, not short-lived helpers it starts.
 */
export function platformMemoryWatch(options: { platform?: NodeJS.Platform; tickMs?: number } = {}): MemoryWatch {
  const tickMs = options.tickMs ?? 250;
  const fallback = residentWatch(tickMs);
  return (options.platform ?? process.platform) === 'darwin' ? footprintWatch(tickMs, fallback) : fallback;
}

/** Physical footprint streamed by one `footprint --sample` helper, falling back to `fallback` if it stops early. */
export function footprintWatch(tickMs: number, fallback: MemoryWatch, executable = '/usr/bin/footprint'): MemoryWatch {
  return (pid, report, signal) => {
    if (signal.aborted) return;
    const args = ['--sample', String(tickMs / 1000), '-f', 'bytes', '--noCategories', '-p', String(pid)];
    const helper = spawn(executable, args, { stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: '', LANG: 'C', LC_ALL: 'C' } });
    let measured = false;
    let buffer = '';
    const stop = () => helper.kill('SIGKILL');
    signal.addEventListener('abort', stop, { once: true });
    helper.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      buffer = (buffer + chunk).slice(-4096);
      for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
        const bytes = footprintBytes(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (bytes !== undefined) { measured = true; report(bytes); }
      }
    });
    const ended = () => {
      signal.removeEventListener('abort', stop);
      if (!measured && !signal.aborted) fallback(pid, report, signal);
    };
    helper.once('error', ended);
    helper.once('exit', ended);
  };
}

/** The footprint in one line of `footprint -f bytes` output, such as `name [123]: 64-bit    Footprint: 62611456 B`. */
export function footprintBytes(line: string) {
  if (/^\s*Summary/.test(line)) return undefined;
  const match = /\bFootprint:\s*(\d+)\s*B\b/.exec(line);
  return match ? Number(match[1]) : undefined;
}

/** Resident size from `/bin/ps -o rss=`, in KiB, polled every `tickMs`. */
export function residentWatch(tickMs: number, executable = '/bin/ps'): MemoryWatch {
  return (pid, report, signal) => {
    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      const ps = spawn(executable, ['-o', 'rss=', '-p', String(pid)], { stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: '', LANG: 'C', LC_ALL: 'C' } });
      let text = '';
      ps.stdout.setEncoding('utf8').on('data', (chunk: string) => { text += chunk; });
      const done = () => {
        busy = false;
        const kib = Number.parseInt(text.trim(), 10);
        if (Number.isFinite(kib) && !signal.aborted) report(kib * 1024);
      };
      ps.once('error', done);
      ps.once('close', done);
    }, tickMs);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
  };
}

/**
 * Bytes of files under `folders`, counted without following links. The walk stops early and returns `Infinity` once
 * it has seen more than `maxEntries` entries, so a job that makes huge numbers of tiny files is stopped too.
 */
export async function folderBytes(folders: readonly string[], maxEntries: number) {
  const tally = { bytes: 0, entries: 0, pending: [...folders] };
  while (tally.pending.length > 0) {
    if (!await countFolder(tally.pending.pop()!, tally, maxEntries)) return Number.POSITIVE_INFINITY;
  }
  return tally.bytes;
}

/** Add one folder's files to `tally` and queue its subfolders; false once the walk is past `maxEntries`. */
async function countFolder(folder: string, tally: { bytes: number; entries: number; pending: string[] }, maxEntries: number) {
  const names = await readdir(folder).catch(() => [] as string[]);
  for (const name of names) {
    if (++tally.entries > maxEntries) return false;
    const path = join(folder, name);
    const stat = await lstat(path).catch(() => undefined);
    if (stat?.isDirectory()) tally.pending.push(path);
    else if (stat) tally.bytes += stat.size;
  }
  return true;
}
