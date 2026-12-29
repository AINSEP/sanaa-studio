import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { setTimeout as wait } from 'node:timers/promises';
import { localTracePath, openTrace } from '@sanaa/trace-sqlite';
import { outcome } from '@sanaa/contracts';
import { z } from 'zod';
import { readAgentProcesses } from '../src/memory.js';

const path = '/api/observability';
const rows = <T extends z.ZodType>(entry: T) => z.object({ rows: z.array(entry) });
const jobRows = rows(z.object({ jobId: z.string(), errorCode: z.string().nullable(), state: z.string(),
  enqueuedAt: z.number().nullable(), startedAt: z.number().nullable(), endedAt: z.number().nullable() }));
const crashRows = rows(z.object({ crashId: z.string(), launchId: z.string().nullable(), reason: z.string().nullable(),
  appVersion: z.string().nullable(), computerModel: z.string().nullable() }));
const launchRows = z.object({ launches: z.array(z.object({
  launchId: z.string(), appVersion: z.string().nullable(), nodeVersion: z.string(),
  osVersion: z.string(), cpuModel: z.string().nullable(), computerModel: z.string().nullable(), memoryBytes: z.number(),
})) });
const timingExamples = z.object({ examples: z.array(z.object({ attributes: z.record(z.string(), z.unknown()).optional() })) });
const cleared = z.object({ removed: z.number() });
const legacyError = 'ERR-ABCD-1234-5678-ABCD';
const handoff = z.object({ type: z.literal('sanaa.ready'), address: z.url(), cookie: z.string() });

async function launch(root: string) {
  const child = spawn(process.execPath, ['--conditions=@sanaa/source', '--import', 'tsx', 'apps/server/src/main.ts'], {
    env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root,
      SANAA_DATA_DIR: root, SANAA_OPEN_BROWSER: '0', SANAA_DESKTOP_PID: String(process.pid) },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const exited = once(child, 'exit');
  const stop = (signal: NodeJS.Signals = 'SIGTERM') => { child.kill(signal); return exited; };
  try {
    const message = await Promise.race([
      once(child, 'message', { signal: AbortSignal.timeout(15_000) }).then(([value]) => handoff.parse(value)),
      exited.then(([code]) => { throw new Error('The server exited before readiness: ' + code); }),
    ]);
    return { ...message, stop };
  } catch (error) { await stop(); throw error; }
}

type Server = Awaited<ReturnType<typeof launch>>;

function request(server: Server, endpoint: string, body?: object) {
  return fetch(server.address + endpoint, { method: body ? 'POST' : 'GET',
    headers: { cookie: server.cookie, ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
}

async function checked(response: Promise<Response>) {
  const result = await response;
  const body = await result.json();
  assert.equal(result.status, 200, JSON.stringify(body));
  return body;
}

async function tool(server: Server, id: string, input: object = {}) {
  const result = outcome.parse(await checked(request(server, '/api/tools/call', { id, input })));
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.value;
}

async function probeJob(server: Server, assetId: string, expected: 'succeeded' | 'failed') {
  const id = randomUUID();
  await tool(server, 'video.probe', { id, assetId });
  const deadline = AbortSignal.timeout(10_000);
  for (;;) {
    const job = z.object({ state: z.string() }).parse(await tool(server, 'video.job.get', { id }));
    if (job.state === expected) return id;
    assert.ok(['running', 'queued'].includes(job.state), JSON.stringify(job));
    await wait(100, undefined, { signal: deadline });
  }
}

async function importClip(server: Server) {
  const { stdout } = await promisify(execFile)('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=s=16x16', '-frames:v', '1',
    '-c:v', 'mpeg4', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1',
  ], { encoding: 'buffer' });
  const name = 'clip.mp4';
  const upload = await checked(fetch(server.address + '/api/uploads?name=' + name, {
    method: 'POST', headers: { cookie: server.cookie, origin: server.address }, body: new Uint8Array(stdout),
  }));
  const { uploadId } = z.object({ uploadId: z.uuid() }).parse(upload);
  const id = randomUUID();
  await tool(server, 'asset.import', { id, uploadId, name, folderId: null });
  return id;
}

async function checkSuccessfulJob(server: Server) {
  const id = await probeJob(server, await importClip(server), 'succeeded');
  const jobs = jobRows.parse(await checked(request(server, path + '/jobs')));
  const job = jobs.rows.find(row => row.jobId === id);
  assert.ok(job, 'Successful video probe is missing from /jobs');
  assert.equal(job.state, 'succeeded');
  assert.equal(job.errorCode, null);
  assert.ok(job.enqueuedAt !== null && job.startedAt !== null && job.endedAt !== null);
  assert.ok(job.enqueuedAt <= job.startedAt && job.startedAt <= job.endedAt);
}

async function checkOwner(server: Server) {
  for (const [route, init] of [[path + '/jobs', {}], [path + '/clear', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  }]] as const) {
    assert.equal((await fetch(server.address + route, init)).status, 403);
  }
  const foreign = await fetch(server.address + path + '/clear', {
    method: 'POST', headers: { cookie: server.cookie, origin: 'https://foreign.invalid', 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(foreign.status, 403);
  const unapproved = outcome.parse(await checked(request(server, '/api/tools/agent', { id: 'observability_clear_trace', input: {} })));
  assert.equal(unapproved.ok ? undefined : unapproved.code, 'approval_required');
}

async function seedLegacyTrace(root: string) {
  // This is the same provider and path Studio used before it started recording launches.
  const trace = await openTrace({ settings: { path: localTracePath(root), scenario: 'default', commit: 'unknown', local: true } });
  assert.ok(trace);
  try {
    await trace.observability.reportError({ error: new Error('Legacy record.'), context: { operation: 'legacy.fixture', incidentId: legacyError } });
  } finally { await trace.close(); }
}

async function checkRecording(server: Server, id: string) {
  const jobs = jobRows.parse(await checked(request(server, path + '/jobs')));
  assert.equal(jobs.rows[0]?.jobId, id);
  assert.equal(jobs.rows[0]?.errorCode, 'not_found');
  const totals = z.object({ succeeded: z.number(), failed: z.number(), running: z.number(), queued: z.number() })
    .parse(await checked(request(server, path + '/jobs/totals')));
  assert.deepEqual(totals, { succeeded: 1, failed: 1, running: 0, queued: 0 });
  const examples = timingExamples.parse(await checked(request(server, path + '/timings/examples?kind=http.request&name=POST%20%2Fapi%2Ftools%2Fcall')));
  assert.ok(examples.examples.some((row: { attributes?: Record<string, unknown> }) => Number(row.attributes?.['db.query_count']) > 0));
  const first = launchRows.parse(await checked(request(server, path + '/timings/launches')));
  const oldLaunch = first.launches[0];
  assert.ok(oldLaunch?.appVersion && oldLaunch.osVersion && oldLaunch.nodeVersion && oldLaunch.cpuModel && oldLaunch.memoryBytes > 0);
  return oldLaunch;
}

async function clearBothWays(server: Server) {
  assert.equal(cleared.parse(await checked(request(server, path + '/clear', { before: 1 }))).removed, 0);
  const call = { id: 'observability_clear_trace', input: {} };
  const refused = outcome.parse(await checked(request(server, '/api/tools/agent', call)));
  assert.ok(!refused.ok && refused.code === 'approval_required');
  const cards = z.array(z.object({ id: z.uuid(), tool: z.string() })).parse(await tool(server, 'studio.approvals.list'));
  const approval = cards.find(card => card.tool === call.id);
  assert.ok(approval);
  await tool(server, 'chat.approval.respond', { id: approval.id, approve: true });
  const clearedByTool = outcome.parse(await checked(request(server, '/api/tools/call', { ...call, approval: approval.id })));
  assert.ok(clearedByTool.ok && cleared.parse(clearedByTool.value).removed > 0);
}

test('the real server records job results and an unclean launch, reads them locally and clears them', { timeout: 55_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-observability-'));
  let server: Server | undefined;
  try {
    await seedLegacyTrace(root);
    server = await launch(root);
    const legacy = await checked(request(server, path + '/errors/by-id?errorId=' + legacyError));
    assert.match(JSON.stringify(legacy), /legacy\.fixture/);
    assert.match(JSON.stringify(await tool(server, 'observability_read_error', { errorId: legacyError })), /legacy\.fixture/);
    const missingId = 'ERR-ABCD-1234-5678-ABCE';
    const missing = z.object({ row: z.null(), outcome: z.literal('unknown') });
    missing.parse(await checked(request(server, path + '/errors/by-id?errorId=' + missingId)));
    missing.parse(await tool(server, 'observability_read_error', { errorId: missingId }));
    await checkSuccessfulJob(server);
    const id = await probeJob(server, randomUUID(), 'failed');
    await checkOwner(server);
    const oldLaunch = await checkRecording(server, id);
    await server.stop('SIGKILL');

    server = await launch(root);
    const crashes = crashRows.parse(await checked(request(server, path + '/crashes')));
    const crash = crashes.rows.find(row => row.launchId === oldLaunch.launchId);
    assert.equal(crash?.reason, 'ended_unexpectedly');
    assert.equal(crash?.appVersion, oldLaunch.appVersion);
    assert.equal(crash?.computerModel, oldLaunch.computerModel);
    assert.equal(crashRows.parse(await tool(server, 'observability_read_crashes')).rows[0]?.crashId, crash.crashId);
    assert.equal(jobRows.parse(await tool(server, 'observability_read_jobs')).rows[0]?.jobId, id);
    await clearBothWays(server);
    assert.deepEqual(jobRows.parse(await tool(server, 'observability_read_jobs')).rows, []);
    assert.deepEqual((crashRows.parse(await checked(request(server, path + '/crashes')))).rows, []);
  } finally {
    await server?.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test('Jini records the live Studio worker tree with raw RSS and CPU readings', { timeout: 10_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-agent-sampling-'));
  const processes = [
    { pid: 11, ppid: 1, name: 'studio-server', rssBytes: 5000, cpuSeconds: 1 },
    { pid: 12, ppid: 11, name: 'node', rssBytes: 6000, cpuSeconds: 2 },
    { pid: 13, ppid: 12, name: 'supervisor', rssBytes: 7000, cpuSeconds: 3 },
    { pid: 14, ppid: 13, name: 'claude', rssBytes: 8000, cpuSeconds: 4 },
    { pid: 15, ppid: 11, name: 'ffmpeg', rssBytes: 9000, cpuSeconds: 5 },
  ];
  let workerPid: number | undefined;
  const agentProcesses = () => readAgentProcesses({ workerPid: () => workerPid, listProcesses: async () => processes });
  let trace: Awaited<ReturnType<typeof openTrace>>;
  try {
    await seedLegacyTrace(root);
    trace = await openTrace({ settings: { path: localTracePath(root), scenario: 'default', commit: 'unknown', local: true } },
      { sampling: { intervalMs: 20, agentProcesses } });
    assert.ok(trace?.local?.reader.readResourceSamples);
    assert.deepEqual(await agentProcesses(), []);
    workerPid = 12;
    assert.deepEqual((await agentProcesses()).map(({ cpuSeconds }) => cpuSeconds), [2, 3, 4]);
    const deadline = AbortSignal.timeout(5_000);
    for (;;) {
      const { rows } = await trace.local.reader.readResourceSamples({ roles: ['cli-child'] });
      const rssByPid = new Map(rows.map(({ pid, rss }) => [pid, rss]));
      const cpuPids = new Set(rows.filter(({ cpuCores }) => cpuCores !== null).map(({ pid }) => pid));
      if (cpuPids.size >= 3) {
        assert.deepEqual(rssByPid, new Map([[12, 6000], [13, 7000], [14, 8000]]));
        assert.deepEqual(cpuPids, new Set([12, 13, 14]));
        break;
      }
      await wait(20, undefined, { signal: deadline });
    }
    workerPid = undefined;
    assert.deepEqual(await agentProcesses(), []);
  } finally {
    await trace?.close();
    await rm(root, { recursive: true, force: true });
  }
});
