import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openSqliteTraceDatabase } from '@jini-ai/provider-plugins/observability-sqlite-trace/load';
import { TraceUnavailableError, traceUnavailable } from '../src/errors.js';
import { openLocalTrace, openSqliteTrace } from '../src/index.js';

const openTraceDatabase = (required: { path: string }) => openSqliteTraceDatabase(required, { validateSchema: false });
const fixtureDirectory = fileURLToPath(new URL('./fixtures/plugin/', import.meta.url));

type FixtureState = { imported?: boolean; disposes: number };

function fixtureState(): FixtureState | undefined {
  const value: unknown = Reflect.get(globalThis, '__sanaaTraceFixture');
  if (!value || typeof value !== 'object') return undefined;
  const disposes: unknown = Reflect.get(value, 'disposes');
  return { disposes: typeof disposes === 'number' ? disposes : 0, imported: Reflect.get(value, 'imported') === true };
}

function settings(directory: string) {
  return { path: join(directory, 'trace.sqlite'), scenario: 'test', commit: 'fixture' };
}

test('local runs keep reported cost and leave interrupted usage unknown', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-cost-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const { path } = settings(directory);
  const trace = openLocalTrace({ path });
  assert.ok(trace);
  const at = Date.now();
  try {
    for (const costUsd of [0.125, null]) {
      const traceId = String(costUsd);
      trace.aiTrace.record({ kind: 'run_started', traceId, runId: traceId, at, agentId: 'fixture',
        provider: null, model: null, sessionId: null, input: null, tags: [] });
      trace.aiTrace.record({ kind: 'run_finished', traceId, at, outcome: costUsd === null ? 'cancelled' : 'succeeded',
        error: null, totals: { turns: 1, toolCalls: 0, toolErrors: 0, inputTokens: null, outputTokens: null, costUsd } });
    }
  } finally { await trace.close(); }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    assert.deepEqual(db.prepare('SELECT cost_usd FROM runs ORDER BY trace_id').all().map(row => row.cost_usd), [0.125, null]);
  } finally { db.close(); }
});

async function writePlugin(optional: { entry?: Buffer; digestOf?: Buffer } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-trace-plugin-'));
  const plugin = join(directory, 'plugin');
  await mkdir(join(plugin, 'server'), { recursive: true });
  const entry = optional.entry ?? await readFile(join(fixtureDirectory, 'server', 'index.mjs'));
  await writeFile(join(plugin, 'server', 'index.mjs'), entry);
  const manifest: Record<string, unknown> = JSON.parse(await readFile(join(fixtureDirectory, 'jini.plugin.json'), 'utf8'));
  manifest.integrity = { 'server/index.mjs': 'sha256-' + createHash('sha256').update(optional.digestOf ?? entry).digest('hex') };
  await writeFile(join(plugin, 'jini.plugin.json'), JSON.stringify(manifest));
  return { directory, manifestPath: join(plugin, 'jini.plugin.json') };
}

function isTraceError(code: string) {
  return (error: unknown) => {
    assert.ok(error instanceof TraceUnavailableError);
    assert.equal(error.code, code);
    return true;
  };
}

test('opens both providers from the fixture and disposes both leases on close', async () => {
  Reflect.deleteProperty(globalThis, '__sanaaTraceFixture');
  const plugin = await writePlugin();
  const trace = await openSqliteTrace({ settings: settings(plugin.directory) }, { manifestPath: plugin.manifestPath });
  assert.equal(typeof trace.aiTrace.record, 'function');
  assert.equal(typeof trace.observability.trackRequest, 'function');
  await trace.close();
  assert.equal(fixtureState()?.disposes, 2);
});

test('refuses an entry whose bytes do not match the manifest digest before importing it', async () => {
  Reflect.deleteProperty(globalThis, '__sanaaTraceFixture');
  const source = await readFile(join(fixtureDirectory, 'server', 'index.mjs'));
  const changed = Buffer.from(source);
  changed[0] = changed[0] === 0x2f ? 0x2e : 0x2f;
  const plugin = await writePlugin({ entry: changed, digestOf: source });
  await assert.rejects(openSqliteTrace({ settings: settings(plugin.directory) }, { manifestPath: plugin.manifestPath }), isTraceError('trace_plugin_digest'));
  assert.equal(fixtureState(), undefined);
});

test('rejects an array in place of the manifest integrity map', async t => {
  const plugin = await writePlugin();
  t.after(() => rm(plugin.directory, { recursive: true, force: true }));
  const manifest = { id: 'fixture/trace', tier: 'tier-3', capabilities: [], integrity: [] };
  await writeFile(plugin.manifestPath, JSON.stringify(manifest));
  await assert.rejects(openSqliteTrace({ settings: settings(plugin.directory) }, { manifestPath: plugin.manifestPath }),
    isTraceError('trace_plugin_invalid'));
});

test('maps a missing manifest to trace_plugin_missing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-trace-missing-'));
  await assert.rejects(openSqliteTrace({ settings: settings(directory) }, { manifestPath: join(directory, 'absent.json') }), isTraceError('trace_plugin_missing'));
});

test('leaves a failure that is not a plugin refusal as it was', () => {
  assert.equal(traceUnavailable(new Error('disk full')), undefined);
});

test('commits a successful transaction and rolls back a throwing one', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-trace-db-'));
  const db = openTraceDatabase({ path: join(directory, 'trace.sqlite') });
  try {
    db.exec({ sql: 'CREATE TABLE entries (id INTEGER PRIMARY KEY, value TEXT NOT NULL)' });
    await db.transaction({ work: () => { db.run({ sql: 'INSERT INTO entries (value) VALUES (?)', params: ['kept'] }); } });
    await assert.rejects(db.transaction({ work: () => {
      db.run({ sql: 'INSERT INTO entries (value) VALUES (?)', params: ['discarded'] });
      throw new Error('rollback');
    } }), /rollback/);
    assert.deepEqual(db.query({ sql: 'SELECT value FROM entries ORDER BY id' }).map(row => row.value), ['kept']);
  } finally { db.close(); }
});

test('closes the SQLite handle once when WAL setup fails and preserves the setup error', t => {
  const setupError = Object.assign(new Error('WAL setup failed'), { code: 'ERR_SQLITE_ERROR' });
  const closeDatabase = DatabaseSync.prototype.close;
  const exec = t.mock.method(DatabaseSync.prototype, 'exec', (_sql: string) => { throw setupError; });
  const close = t.mock.method(DatabaseSync.prototype, 'close', function (this: DatabaseSync) {
    closeDatabase.call(this);
    throw new Error('Driver reported a close failure');
  });

  assert.throws(() => openTraceDatabase({ path: ':memory:' }), error => error === setupError);
  assert.deepEqual(exec.mock.calls.map(call => call.arguments), [['PRAGMA journal_mode = WAL']]);
  assert.equal(close.mock.callCount(), 1);
  const handle = close.mock.calls[0]?.this;
  assert.ok(handle instanceof DatabaseSync);
  assert.equal(handle, exec.mock.calls[0]?.this);
  assert.equal(handle.isOpen, false);
});
