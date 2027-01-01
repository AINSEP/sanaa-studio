import assert from 'node:assert/strict';
import test from 'node:test';
import { memorySnapshot } from '@sanaa/contracts';
import type { ProcessPrivateMemory, ProcessUsage } from '@jini-ai/core/contracts/site/platform-process';
import { createMemoryReader } from '../src/memory.js';

function processRow(pid: number, ppid: number, name: string): ProcessUsage {
  return { pid, ppid, name, rssBytes: 20_000_000, cpuSeconds: 2 };
}
function sampler(initial: ProcessUsage[], options: { rootPid?: number; windows?: boolean; memory?: ProcessPrivateMemory } = {}) {
  let now = 0;
  let sampleCount = 0;
  const read = createMemoryReader({
    rootPid: options.rootPid ?? 1, serverPid: 2, windows: options.windows ?? false,
    totalMemory: () => 8_000_000_000, now: () => now,
    listProcesses: async () => initial.map(row => ({ ...row })),
    sampleMemory: async ({ pids }) => {
      sampleCount++;
      return options.memory ?? { metric: 'unavailable', readings: pids.map(pid => ({ pid, bytes: null })) };
    },
  });
  return { read, sampleCount: () => sampleCount, at: (value: number) => { now = value; } };
}

test('assigns roles only to Studio-owned processes and uses the raw names and RSS fallback', async () => {
  const rows = [
    processRow(1, 90, 'studio'), processRow(2, 1, 'node'), processRow(3, 2, 'FFMPEG.EXE'),
    processRow(4, 3, 'ffprobe'), processRow(5, 2, 'claude'), processRow(6, 2, 'codex'),
    processRow(7, 2, 'gemini.cmd'), processRow(8, 2, 'agy'), processRow(9, 1, 'native-renderer'),
    processRow(10, 90, 'foreign'), processRow(11, 2, 'ps'),
  ];
  const snapshot = memorySnapshot.parse(await sampler(rows).read());
  assert.deepEqual(snapshot.rows.map(({ name, role, group }) => [name, role, group]), [
    ['studio', 'Main process', 'app'], ['node', 'Server', 'workspace'], ['FFMPEG.EXE', 'Video tools', 'workspace'],
    ['ffprobe', 'Video tools', 'workspace'], ['claude', 'AI assistant', 'workspace'], ['codex', 'AI assistant', 'workspace'],
    ['gemini.cmd', 'AI assistant', 'workspace'], ['agy', 'AI assistant', 'workspace'], ['native-renderer', 'native-renderer', 'app'],
  ]);
  assert.equal(snapshot.metric, 'rss-approx');
  assert.deepEqual(snapshot.total, { bytes: 180_000_000, cpuPercent: null, highCpu: false, highMemory: false });
  assert.ok(snapshot.rows.every(row => row.cpuPercent === null));
});

test('browser root is the main process and missing rows do not imply zero usage', async () => {
  const options = { rootPid: 2 };
  const snapshot = await sampler([processRow(2, 1, 'node'), processRow(3, 2, 'helper')], options).read();
  assert.equal(snapshot.rows[0]?.role, 'Main process');
  assert.equal(snapshot.rows[0]?.group, 'app');
  assert.equal(snapshot.rows[1]?.group, 'workspace');
  const missing = await sampler([], options).read();
  assert.equal(missing.total.bytes, null);
  assert.equal(missing.metric, 'unavailable');
});

test('warns at inclusive decimal memory thresholds and flags RSS as an approximate total if mixed', async () => {
  const rows = [processRow(1, 90, 'studio'), processRow(2, 1, 'node'), processRow(3, 2, 'ffmpeg')];
  const readings = [{ pid: 1, bytes: 1_500_000_000 }, { pid: 2, bytes: 480_000_000 }];
  const memory = { metric: 'physical-footprint', readings } as const;
  const boundary = await sampler(rows, { memory }).read();
  assert.equal(boundary.total.bytes, 2_000_000_000);
  assert.equal(boundary.metric, 'rss-approx');
  assert.equal(boundary.total.highMemory, true);
  assert.deepEqual(boundary.rows.map(row => [row.metric, row.highMemory]), [
    ['physical-footprint', true], ['physical-footprint', false], ['rss-approx', false],
  ]);
  readings[0]!.bytes--;
  const below = await sampler(rows, { memory }).read();
  assert.equal(below.total.highMemory, false);
  assert.equal(below.rows[0]?.highMemory, false);
});

test('reports CPU after one delta and warns only after two consecutive readings at 80% or higher', async () => {
  const root = processRow(1, 90, 'studio');
  root.cpuSeconds = 0;
  const fake = sampler([root]);
  assert.equal((await fake.read()).total.cpuPercent, null);
  fake.at(5000);
  root.cpuSeconds = 4;
  const first = await fake.read();
  assert.equal(first.total.cpuPercent, 80);
  assert.equal(first.total.highCpu, false);
  fake.at(10_000);
  root.cpuSeconds = 8;
  const second = await fake.read();
  assert.equal(second.rows[0]?.highCpu, true);
  assert.equal(second.total.highCpu, true);
  fake.at(15_000);
  const idle = await fake.read();
  assert.equal(idle.total.cpuPercent, 0);
  assert.equal(idle.total.highCpu, false);
});

test('requests share one sample and 5s cache while returning the cadence for each caller', async () => {
  const rows = [processRow(1, 90, 'studio')];
  const fake = sampler(rows);
  const [closed, open] = await Promise.all([fake.read(), fake.read({ panelOpen: true })]);
  assert.equal(closed.pollIntervalMs, 60_000);
  assert.equal(open.pollIntervalMs, 5000);
  assert.equal(open.rows, closed.rows);
  fake.at(4999);
  await fake.read({ panelOpen: true });
  assert.equal(fake.sampleCount(), 1);
  fake.at(5000);
  await fake.read();
  assert.equal(fake.sampleCount(), 2);
  const windows = sampler(rows, { windows: true });
  assert.equal((await windows.read({ panelOpen: true })).pollIntervalMs, 10_000);
  assert.equal((await windows.read({ panelOpen: false })).pollIntervalMs, 60_000);
});

test('a clock set back does not keep the old sample', async () => {
  const fake = sampler([processRow(1, 90, 'studio')]);
  fake.at(60_000);
  await fake.read();
  fake.at(1000);
  await fake.read();
  assert.equal(fake.sampleCount(), 2);
});

test('rows keep the order of the snapshot, leave out its own sampler and survive a missing root or a loop', async () => {
  const pids = async (rows: ProcessUsage[]) => (await sampler(rows).read()).rows.map(row => row.pid);
  assert.deepEqual(await pids([
    processRow(30, 20, 'ffmpeg'), processRow(20, 1, 'node'), processRow(40, 1, 'ps'), processRow(50, 40, 'helper'),
    processRow(1, 90, 'studio'), processRow(60, 90, 'other'),
  ]), [30, 20, 50, 1]);
  assert.deepEqual(await pids([processRow(20, 1, 'node'), processRow(30, 20, 'ffmpeg')]), [20, 30]);
  assert.deepEqual(await pids([processRow(1, 20, 'studio'), processRow(20, 1, 'node')]), [1, 20]);
});
