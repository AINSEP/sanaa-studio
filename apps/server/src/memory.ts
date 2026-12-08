import { listProcessUsage, sampleProcessPrivateMemory } from '@jini-ai/platform/process';
import type { ProcessUsage } from '@jini-ai/core/contracts/site/platform-process';

export function ownedProcesses(rows: ProcessUsage[], pid: number) {
  const owned = new Set([pid]);
  let size = 0;
  while (owned.size > size) {
    size = owned.size;
    for (const row of rows) if (owned.has(row.ppid)) owned.add(row.pid);
  }
  return rows.filter(row => owned.has(row.pid) && !['ps', 'powershell.exe', 'pwsh'].includes(row.name.toLowerCase()));
}
type Snapshot = {
  rows: Array<ProcessUsage & { group: string; bytes: number; metric: string; cpuPercent: number | null; highCpu: boolean }>;
  metric: string;
};

export function createMemoryReader(required: { rootPid: number; serverPid: number; now: () => number }) {
  let saved: Snapshot | undefined;
  let sampledAt = -Infinity;
  let active: Promise<Snapshot> | undefined;
  const sample = async (): Promise<Snapshot> => {
    const snapshot = ownedProcesses(await listProcessUsage(), required.rootPid);
    const workspace = new Set(ownedProcesses(snapshot, required.serverPid).map(row => row.pid));
    if (required.rootPid === required.serverPid) workspace.delete(required.serverPid);
    const read = await sampleProcessPrivateMemory({ pids: snapshot.map(row => row.pid) });
    const elapsed = (required.now() - sampledAt) / 1000;
    const rows = snapshot.map(item => processRow({ item, workspace, read, elapsed, saved }));
    return { rows, metric: read.metric };
  };
  return async () => {
    if (saved && required.now() - sampledAt < 5000) return saved;
    active ??= sample().then(value => {
      sampledAt = required.now(); saved = value; return value;
    }).finally(() => { active = undefined; });
    return active;
  };
}

function processRow(input: { item: ProcessUsage; workspace: Set<number>; read: Awaited<ReturnType<typeof sampleProcessPrivateMemory>>; elapsed: number; saved?: Snapshot }) {
  const { item, read, workspace, elapsed, saved } = input;
  const bytes = read.readings.find(row => row.pid === item.pid)?.bytes ?? null;
  const prior = saved?.rows.find(row => row.pid === item.pid);
  const cpuPercent = prior && elapsed > 0 ? Math.max(0, (item.cpuSeconds - prior.cpuSeconds) / elapsed * 100) : null;
  return { ...item, group: workspace.has(item.pid) ? 'workspace' : 'app', bytes: bytes ?? item.rssBytes,
    metric: bytes === null ? 'rss-approx' : read.metric, cpuPercent, highCpu: isHigh(cpuPercent, prior?.cpuPercent) };
}
function isHigh(cpu: number | null, before: number | null | undefined) {
  return (cpu ?? 0) >= 80 && (before ?? 0) >= 80;
}
