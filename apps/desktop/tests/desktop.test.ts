import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { craftEnginePaths, desktopUpdateChannel } from '@sanaa/contracts';
import { automationSwitches } from '../src/automation.js';
import { quitThroughServer, type OwnedServer } from '../src/lifecycle.js';
import { proxyStudio, studioUrl } from '../src/proxy.js';
import { createDesktopReporter } from '../src/reporter.js';
import { serverEnvironment, serverExecutable, spawnServer } from '../src/server-child.js';

test('automation is opt-in, binds to loopback and supports an alternate port', () => {
  assert.deepEqual(automationSwitches({ args: [] }), []);
  assert.deepEqual(automationSwitches({ args: ['--enable-sanaa-automation'] }), [['remote-debugging-address', '127.0.0.1'], ['remote-debugging-port', '9222']]);
  assert.equal(automationSwitches({ args: [], customPort: '9333' })[1]?.[1], '9333', 'Desktop can avoid a local conflict.');
  assert.deepEqual(automationSwitches({ args: ['--disable-sanaa-automation'] }), [], 'The off switch omits all debug switches.');
  assert.throws(() => automationSwitches({ args: [], customPort: '-1' }), 'Invalid ports are not accepted.');
});

test('the desktop protocol does not proxy pairing, MCP or cross-site requests', async () => {
  const target = { address: 'http://127.0.0.1:1', cookie: 'not-used' };
  for (const path of ['/mcp', '/api/owner/pair', '/mcp/', '/mcp/sse', '//mcp', '/MCP', '/%6dcp', '/api/owner/pair/', '/api//owner/pair',
    '/api\\owner\\pair', '/x/../mcp']) {
    assert.equal((await proxyStudio({ ...target, request: new Request('sanaa://studio' + path) })).status, 404);
  }
  const rejected: Record<string, string>[] = [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'null' }];
  for (const headers of rejected) {
    const request = new Request('sanaa://studio/api/tools/call', { headers });
    assert.equal((await proxyStudio({ ...target, request })).status, 403);
  }
});
test('desktop protocol accepts history routes and refuses other origins', () => {
  assert.equal(studioUrl('sanaa://studio/canvas/cover')?.pathname, '/canvas/cover', 'History paths are supported.');
  assert.equal(studioUrl('sanaa://other/canvas'), undefined, 'Other authorities cannot proxy the server.');
  assert.equal(studioUrl('https://studio/canvas'), undefined, 'External navigation is not allowed.');
});

test('Linux runs the server on a real Node, because Electron loads a GLib that crashes sharp', () => {
  const launch = { packaged: true, resources: 'resources', execPath: 'electron' };
  const env = { npm_node_execpath: 'node' };
  assert.equal(serverExecutable(launch, { platform: 'linux', env: {} }), join('resources', 'payload', 'node'));
  assert.equal(serverExecutable({ ...launch, packaged: false }, { platform: 'linux', env }), 'node');
  assert.equal(serverExecutable(launch, { platform: 'darwin', env }), 'electron');
  assert.equal(serverExecutable(launch, { platform: 'win32', env }), 'electron');
});

test('the server child receives only the configured application data directories', () => {
  const launch = { path: '', data: 'data', studio: 'studio', agent: 'agent' };
  const forwarded = serverEnvironment(launch, { XDG_DATA_HOME: 'owner-data', XDG_CONFIG_HOME: 'owner-config', OTHER_TOKEN: 'ignored' });
  assert.equal(forwarded.XDG_DATA_HOME, 'owner-data');
  assert.equal(forwarded.XDG_CONFIG_HOME, 'owner-config');
  assert.equal(forwarded.OTHER_TOKEN, undefined);
  assert.equal(serverEnvironment(launch, {}).XDG_CONFIG_HOME, undefined);
});

test('the desktop forwards every Craft engine override to the server it starts', () => {
  const launch = { path: '', data: '/data', studio: '/studio', agent: '/agent' };
  const parent = Object.fromEntries(craftEnginePaths.map(([, variable], index) => [variable, '/engines/' + index]));
  const forwarded = serverEnvironment(launch, parent);
  for (const [, variable] of craftEnginePaths) assert.equal(forwarded[variable], parent[variable], variable);
  for (const [, variable] of craftEnginePaths) delete parent[variable];
  const empty = serverEnvironment(launch, parent);
  for (const [, variable] of craftEnginePaths) assert.equal(variable in empty, false, 'Unset overrides stay absent: ' + variable);
});

function server(exitCode: number | null, signalCode: string | null) {
  const listeners: (() => void)[] = [];
  const calls = { stop: 0 };
  const owned: OwnedServer = {
    child: { exitCode, signalCode, once: (_event, listener) => listeners.push(listener) },
    stop: () => { calls.stop += 1; },
  };
  return { owned, calls, close: () => listeners.forEach(listener => listener()) };
}

test('quitting does not wait on a server that a signal already killed', () => {
  const killed = server(null, 'SIGKILL');
  let prevented = 0;
  let stops = 0;
  let quits = 0;
  quitThroughServer({ event: { preventDefault: () => { prevented += 1; } }, server: killed.owned, stopping: false,
    beginStop: () => { stops += 1; }, quit: () => { quits += 1; } });
  assert.equal(prevented, 0, 'A child killed by a signal has no pending close event, so quit must proceed.');
  assert.equal(killed.calls.stop, 0);
  assert.equal(quits, 0);
});

test('quitting stops a live server first and quits once it closes', () => {
  const live = server(null, null);
  let prevented = 0;
  let stopping = false;
  let quits = 0;
  quitThroughServer({ event: { preventDefault: () => { prevented += 1; } }, server: live.owned, stopping,
    beginStop: () => { stopping = true; }, quit: () => { quits += 1; } });
  assert.equal(prevented, 1);
  assert.equal(stopping, true);
  assert.equal(live.calls.stop, 1);
  assert.equal(quits, 0, 'Quit waits for the server to close.');
  live.close();
  assert.equal(quits, 1);
});

test('a quit already in progress is not repeated', () => {
  const live = server(null, null);
  let prevented = 0;
  quitThroughServer({ event: { preventDefault: () => { prevented += 1; } }, server: live.owned, stopping: true,
    beginStop: () => { throw new Error('must not restart shutdown'); }, quit: () => { throw new Error('must not quit twice'); } });
  assert.equal(prevented, 0);
  assert.equal(live.calls.stop, 0);
});

test('an error ID shown to the owner is written to the desktop log with its error', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-desktop-log-'));
  try {
    const logPath = join(directory, 'not-made-yet', 'main.log');
    const { reporter } = createDesktopReporter({ logPath, version: '1.2.3' });
    const { errorId } = reporter.record({ error: new Error('the server did not answer'), operation: 'desktop.start', step: 'Open Studio' });
    const written = await readFile(logPath, 'utf8');
    assert.ok(written.includes(errorId));
    assert.ok(written.includes('the server did not answer'));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('quitting after a failed server launch is not blocked', async () => {
  const server = spawnServer({ exec: process.execPath, entry: 'no-such-server-entry.js', studio: '', agent: '', data: '', path: '' });
  await assert.rejects(server.ready);
  await setImmediate();
  let prevented = false;
  quitThroughServer({ event: { preventDefault: () => { prevented = true; } }, server, stopping: false,
    beginStop: () => undefined, quit: () => undefined });
  assert.equal(prevented, false);
});

test('a failed desktop update request is recorded and returns only a reference', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-desktop-ipc-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const entry = join(directory, 'server.cjs');
  const logPath = join(directory, 'main.log');
  await writeFile(entry, `
    process.send({ type: 'sanaa.ready', address: 'http://127.0.0.1:1234', cookie: 'sanaa_owner=' + 'a'.repeat(64) });
    process.once('message', message => {
      process.exitCode = Number(message.ok !== false || typeof message.errorId !== 'string' || JSON.stringify(message).includes('update fixture failed'));
      process.disconnect();
    });
    process.send({ jiniIpc: 1, kind: 'request', channel: ${JSON.stringify(desktopUpdateChannel)}, id: 'update-test', payload: { action: 'get' } });
  `);
  const { reporter } = createDesktopReporter({ logPath, version: '1.2.3' });
  const server = spawnServer({ exec: process.execPath, entry, studio: '', agent: '', data: '', path: '' }, {
    reporter, handle: async () => { throw new Error('update fixture failed'); },
  });
  context.after(server.stop);
  const exit = new Promise<number | null>(resolve => server.child.once('exit', resolve));
  await server.ready;
  assert.equal(await exit, 0);
  assert.match(await readFile(logPath, 'utf8'), /update fixture failed/);
});
