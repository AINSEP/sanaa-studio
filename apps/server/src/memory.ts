import { selectProcessTree } from '@jini-ai/observability/support-bundle';
import type { ProcessPrivateMemory, ProcessUsage } from '@jini-ai/core/contracts/site/platform-process';
import type { MemoryProcess, MemoryRequest, MemorySnapshot } from '@sanaa/contracts';

const cacheMs = 5000;
const heavyProcessBytes = 1_500_000_000;
type ProcessTree = { rootPid: number; serverPid: number };
type MemoryPorts = ProcessTree & {
  now(): number;
  listProcesses(): Promise<ProcessUsage[]>;
  sampleMemory(input: { pids: readonly number[] }): Promise<ProcessPrivateMemory>;
  totalMemory(): number;
  windows: boolean;
};
type Sample = Omit<MemorySnapshot, 'pollIntervalMs'> & { usageAt: number; completedAt: number };

function ownedProcesses(rows: ProcessUsage[], rootPid: number) {
  // The root is always part of its own tree, so a snapshot taken without it still shows what runs below.
  const tree = selectProcessTree({ rows: [{ pid: rootPid, ppid: 0 }, ...rows.map(({ pid, ppid }) => ({ pid, ppid }))], rootPid });
  const owned = new Set(tree.map(row => row.pid));
  return rows.filter(row => owned.has(row.pid) && !['ps', 'powershell.exe', 'pwsh'].includes(row.name.toLowerCase()));
}

/** The agent worker is started lazily and owns the supervised CLI processes below it. */
export async function readAgentProcesses({ workerPid, listProcesses }: Pick<MemoryPorts, 'listProcesses'> & { workerPid(): number | undefined }) {
  const rootPid = workerPid();
  if (rootPid === undefined) return [];
  const rows = await listProcesses();
  if (workerPid() !== rootPid) return [];
  return selectProcessTree({ rows, rootPid }).map(({ pid, rssBytes, cpuSeconds }) => ({ pid, rssBytes, cpuSeconds }));
}

function processRole(row: ProcessUsage, tree: ProcessTree) {
  if (row.pid === tree.rootPid) return 'Main process';
  if (row.pid === tree.serverPid) return 'Server';
  const executable = row.name.toLowerCase().replace(/\.(exe|cmd)$/, '');
  if (['ffmpeg', 'ffprobe'].includes(executable)) return 'Video tools';
  if (['claude', 'codex', 'gemini', 'agy', 'opencode', 'opencode-cli'].includes(executable)) return 'AI assistant';
  return row.name;
}

function pollInterval(request: MemoryRequest, windows: boolean) {
  if (!request.panelOpen) return 60_000;
  return windows ? 10_000 : cacheMs;
}

/** A negative age means the clock was set back, so the sample's age is unknown. */
function isFresh(age: number) {
  return age >= 0 && age < cacheMs;
}

export function createMemoryReader(ports: MemoryPorts): (request?: MemoryRequest) => Promise<MemorySnapshot> {
  let saved: Sample | undefined;
  let active: Promise<Sample> | undefined;
  const currentSample = () => {
    if (saved && isFresh(ports.now() - saved.completedAt)) return saved;
    active ??= sample(ports, saved).then(value => { saved = value; return value; })
      .finally(() => { active = undefined; });
    return active;
  };
  return async (request = {}) => {
    const { rows, metric, total } = await currentSample();
    return { rows, metric, total, pollIntervalMs: pollInterval(request, ports.windows) };
  };
}

async function sample(ports: MemoryPorts, saved: Sample | undefined): Promise<Sample> {
  const owned = ownedProcesses(await ports.listProcesses(), ports.rootPid);
  const usageAt = ports.now();
  const workspace = new Set(ownedProcesses(owned, ports.serverPid).map(row => row.pid));
  workspace.delete(ports.rootPid);
  const memory = await ports.sampleMemory({ pids: owned.map(row => row.pid) });
  const bytes = new Map(memory.readings.map(row => [row.pid, row.bytes]));
  const previous = new Map(saved?.rows.map(row => [row.pid, row]));
  const elapsed = saved ? (usageAt - saved.usageAt) / 1000 : 0;
  const rows = owned.map(row => {
    const privateBytes = bytes.get(row.pid) ?? null;
    return processRow(row, previous.get(row.pid), {
      bytes: privateBytes ?? row.rssBytes,
      metric: privateBytes === null ? 'rss-approx' : memory.metric,
      elapsed, role: processRole(row, ports), group: workspace.has(row.pid) ? 'workspace' : 'app',
    });
  });
  const total = summarize(rows, ports.totalMemory());
  const metric = rows.some(row => row.metric === 'rss-approx') ? 'rss-approx' : memory.metric;
  return { rows, total, metric: total.bytes === null ? 'unavailable' : metric, usageAt, completedAt: ports.now() };
}

function processRow(row: ProcessUsage, prior: MemoryProcess | undefined, reading: {
  bytes: number;
  metric: MemoryProcess['metric'];
  elapsed: number;
  role: string;
  group: MemoryProcess['group'];
}): MemoryProcess {
  const { elapsed, ...values } = reading;
  const cpuPercent = prior && prior.name === row.name && elapsed > 0
    ? Math.max(0, (row.cpuSeconds - prior.cpuSeconds) / elapsed * 100) : null;
  return { ...row, ...values, cpuPercent, highMemory: values.bytes >= heavyProcessBytes,
    highCpu: (cpuPercent ?? 0) >= 80 && (prior?.cpuPercent ?? 0) >= 80 };
}

function addReading(total: number | null, value: number | null) {
  return value === null ? total : (total ?? 0) + value;
}

function summarize(rows: MemoryProcess[], physicalMemory: number): MemorySnapshot['total'] {
  const bytes = rows.reduce<number | null>((total, row) => addReading(total, row.bytes), null);
  const cpuPercent = rows.reduce<number | null>((total, row) => addReading(total, row.cpuPercent), null);
  return { bytes, cpuPercent, highMemory: bytes !== null && bytes >= physicalMemory * .25,
    highCpu: rows.some(row => row.highCpu) };
}
