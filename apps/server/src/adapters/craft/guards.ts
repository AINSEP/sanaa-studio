import { spawn, type ChildProcess } from 'node:child_process';
import { lstat, readdir } from 'node:fs/promises';
import { totalmem } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { aggregateProcessMemory, selectProcessTree } from '@jini-ai/diagnostics';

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
 * The memory watch for this platform. On macOS both the engine leader's physical footprint (Activity Monitor's figure,
 * which counts compressed memory) and the whole process tree's resident size are watched; elsewhere the tree's
 * resident size is. A breach of either stops the job. Neither needs a native addon.
 */
export function platformMemoryWatch(options: {
  platform?: NodeJS.Platform; tickMs?: number; startCensus?: StartCensus;
} = {}): MemoryWatch {
  const tickMs = options.tickMs ?? 250;
  const tree = residentWatch(tickMs, options.startCensus);
  if ((options.platform ?? process.platform) !== 'darwin') return tree;
  const footprint = footprintWatch(tickMs, () => undefined);
  return (pid, report, signal) => {
    footprint(pid, report, signal);
    tree(pid, report, signal);
  };
}

/** Physical footprint streamed by one `footprint --sample` helper, falling back to `fallback` if it stops early. */
function footprintWatch(tickMs: number, fallback: MemoryWatch, executable = '/usr/bin/footprint'): MemoryWatch {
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

type StartCensus = () => Pick<ChildProcess, 'once' | 'kill'> & { stdout: Readable };

const censusDeadlineMs = 1000;
const censusTextLimit = 1_000_000;

const startProcessCensus: StartCensus = () => spawn('/bin/ps', ['-axo', 'pid=,ppid=,rss='], {
  stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: '', LANG: 'C', LC_ALL: 'C' },
});

/** Resident size of the process tree from `/bin/ps`, polled every `tickMs`. */
function residentWatch(tickMs: number, startCensus = startProcessCensus): MemoryWatch {
  return (pid, report, signal) => {
    if (signal.aborted) return;
    let stopSample: (() => void) | undefined;
    const timer = setInterval(() => {
      if (stopSample) return;
      stopSample = sampleCensus(startCensus(), text => {
        stopSample = undefined;
        if (text === undefined || signal.aborted) return;
        const bytes = processTreeBytes(text, pid);
        if (bytes !== undefined) report(bytes);
      });
    }, tickMs);
    signal.addEventListener('abort', () => {
      clearInterval(timer);
      stopSample?.();
    }, { once: true });
  };
}

/** Keep the sample active until the helper closes, including after a stop request. */
function sampleCensus(ps: ReturnType<StartCensus>, done: (text?: string) => void) {
  let text = '';
  let truncated = false;
  let stopped = false;
  let settled = false;
  const stop = () => {
    if (stopped || settled) return;
    stopped = true;
    clearTimeout(deadline);
    ps.kill('SIGKILL');
    ps.stdout.destroy();
  };
  const finish = (code: number | null) => {
    if (settled) return;
    settled = true;
    clearTimeout(deadline);
    done(code === 0 && !stopped && !truncated ? text : undefined);
  };
  const deadline = setTimeout(stop, censusDeadlineMs);
  ps.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    if (truncated) return;
    truncated = text.length + chunk.length > censusTextLimit;
    if (!truncated) text += chunk;
  });
  // A spawn error may be followed by close; an error during kill still leaves close responsible for reaping.
  ps.once('error', () => { if (!stopped) finish(null); });
  ps.once('close', finish);
  return stop;
}

/** `ps -o pid=,ppid=,rss=` lines as process rows; malformed lines are ignored. */
function processRows(text: string) {
  return text.split('\n').flatMap(line => {
    const values = line.trim().split(/\s+/);
    if (values.length < 3) return [];
    const [pid, ppid, rss] = [Number(values[0]), Number(values[1]), Number(values[2])];
    if (!Number.isSafeInteger(pid) || !Number.isSafeInteger(ppid) || !Number.isSafeInteger(rss) || rss < 0) return [];
    return [{ pid, ppid, rss }];
  });
}

/** The RSS in bytes of `root` and every descendant it owns, or undefined when `root` is not listed. */
export function processTreeBytes(text: string, root: number) {
  const tree = selectProcessTree({ rows: processRows(text), rootPid: root });
  if (tree.length === 0) return undefined;
  const processes = tree.map(({ pid, rss }) => ({ id: pid, kind: 'craft', rssBytes: rss * 1024 }));
  return aggregateProcessMemory({ processes })[0]?.rssBytes;
}

/**
 * Bytes of files under `folders`, counted without following links. The walk stops early and returns `Infinity` once
 * it has seen more than `maxEntries` entries, so a job that makes huge numbers of tiny files is stopped too.
 */
export async function folderBytes(folders: readonly string[], maxEntries: number) {
  const tally = { bytes: 0, entries: 0, pending: [...folders] };
  for (let folder = tally.pending.pop(); folder !== undefined; folder = tally.pending.pop()) {
    if (!await countFolder(folder, tally, maxEntries)) return Number.POSITIVE_INFINITY;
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
