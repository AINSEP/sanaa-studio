import { spawn, type ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
import { aggregateProcessMemory, selectProcessTree } from '@jini-ai/observability/support-bundle';

import { footprintBytes, type MemoryWatch } from '@jini-ai/platform/sandbox';

export { folderBytes, footprintBytes, guardLimits, memoryBudget, type GuardLimits, type MemoryWatch } from '@jini-ai/platform/sandbox';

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
