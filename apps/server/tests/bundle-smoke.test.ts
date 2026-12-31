import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { chatAgent, moduleListing } from '@sanaa/contracts';
import { proxyStudio } from '../../desktop/src/proxy.js';
import { spawnServer } from '../../desktop/src/server-child.js';
import { acquireSqliteLock } from '@jini-ai/db/sqlite';
import { compose } from '../src/composition/index.js';

// Loading unbundled TypeScript on a cold worker needs a wider fixture watchdog.
const sourceStartupLimit = 30_000;

test('the built chat worker has the Jini module it loads from its folder', async () => {
  const module: unknown = await import(pathToFileURL(resolve('apps/agent/dist/delete-plugin.js')).href);
  assert.equal(typeof (module as { default?: unknown }).default, 'function');
});

test('compiled loopback host serves history routes and delegates dock runs to its MCP-only worker', async () => {
  const entry = resolve('apps/server/dist/server.mjs');
  await access(entry);
  const root = await mkdtemp(resolve('.cache', 'sanaa-bundle-'));
  const child = spawn(process.execPath, ['--optimize-for-size', entry], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root, SANAA_DATA_DIR: root, SANAA_OPEN_BROWSER: '0' },
  });
  const exits = once(child, 'exit');
  try {
    const address = await ready(child);
    if (process.platform !== 'win32') assert.equal((await stat(resolve(root, 'mcp.json'))).mode & 0o777, 0o600);
    await verifyUi(address);
    await verifyDiagnosticsInput(address);
    await verifyChat(address);
  } finally {
    child.kill('SIGTERM');
    const deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exits;
    clearTimeout(deadline);
    await rm(root, { recursive: true, force: true });
  }
});

test('compiled host hands Electron its owner session over child IPC for the Studio proxy', async () => {
  const entry = resolve('apps/server/dist/server.mjs');
  await access(entry);
  const root = await mkdtemp(resolve('.cache', 'sanaa-proxy-'));
  const child = spawnServer({ exec: process.execPath, entry, studio: resolve('apps/studio/dist'), agent: resolve('apps/agent/dist/agent.mjs'),
    data: root, path: process.env.PATH ?? '' });
  const exits = once(child.child, 'exit');
  try {
    const { address, cookie } = await child.ready;
    await verifyDesktopApproval({ address, cookie });
    const request = new Request('sanaa://studio/api/tools/call', { method: 'POST', headers: {
      'content-type': 'application/json', cookie: 'sanaa_owner=not-owner',
    }, body: JSON.stringify({ id: 'chat.conversation.list', input: {} }) });
    const locked = await fetch(address + '/api/tools/call', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'settings.local_access.set', input: { localAccess: 'locked' } }),
    });
    assert.equal(locked.status, 200);
    assert.equal(locked.headers.get('set-cookie'), null);
    const response = await proxyStudio({ request, address, cookie });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.deepEqual(await response.json(), { ok: true, value: [] });
  } finally {
    child.stop();
    await exits;
    await rm(root, { recursive: true, force: true });
  }
});

async function verifyDesktopApproval({ address, cookie }: { address: string; cookie: string }) {
  const headers = { 'content-type': 'application/json' };
  const denied = await fetch(address + '/api/tools/call', {
    method: 'POST', headers, body: JSON.stringify({ id: 'chat.send', input: { message: 'Review this reply.' } }),
  });
  assert.equal(denied.status, 200);
  assert.match(await denied.text(), /approval_required/);
  const call = (id: string, input: object) => proxyStudio({ address, cookie, request: new Request('sanaa://studio/api/tools/call', {
    method: 'POST', headers, body: JSON.stringify({ id, input }),
  }) });
  const listed = await call('studio.approvals.list', {});
  assert.equal(listed.status, 200);
  const { value: [card] } = await listed.json() as { value: { id: string; tool: string }[] };
  assert.equal(card?.tool, 'chat.send');
  const response = await call('chat.approval.respond', { id: card.id, approve: false });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, value: { accepted: true } });
}

test('startup from source loads the default guidance and removes a dead legacy PID', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-stale-'));
  const marker = resolve(root, 'server.pid');
  await writeFile(marker, '2147483647');
  const child = sourceServer(root);
  const exits = once(child, 'exit');
  try {
    await ready(child, sourceStartupLimit);
    await assert.rejects(access(marker), { code: 'ENOENT' });
  } finally {
    child.kill('SIGTERM');
    await exits;
    await rm(root, { recursive: true, force: true });
  }
});

// Records every script the server launches. Swapping the built worker on disk would break whatever else reads that shared build output.
const recordLaunches = `
import childProcess from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
for (const name of ['spawn', 'fork']) {
  const real = childProcess[name];
  childProcess[name] = (...args) => {
    appendFileSync(process.env.LAUNCH_LOG, JSON.stringify(args.slice(0, 2)) + '\\n');
    return real(...args);
  };
}
syncBuiltinESMExports();
`;

test('the source host lists assistants from the source worker, never the built one', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-source-agent-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const log = resolve(root, 'launches.jsonl');
  const child = sourceServer(root, { LAUNCH_LOG: log }, { preloaded: recordLaunches });
  const exits = once(child, 'exit');
  try {
    const address = await ready(child, sourceStartupLimit);
    const response = await fetch(address + '/api/agents', { signal: AbortSignal.timeout(50_000) });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    const { agents } = JSON.parse(body) as { agents: unknown };
    assert.ok(chatAgent.array().parse(agents).some(agent => agent.id === 'local'));
    const launches = await readFile(log, 'utf8');
    assert.ok(launches.includes(JSON.stringify(resolve('apps/agent/src/main.ts'))), launches);
    assert.ok(!launches.includes(JSON.stringify(resolve('apps/agent/dist/agent.mjs'))), launches);
  } finally {
    child.kill('SIGTERM');
    await exits;
  }
});

test('startup reports a missing guidance file with its reference and redacts credentials', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-guidance-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const secret = 'fixture-sensitive-value';
  const stderr = await failedSourceStartup(root, {
    SANAA_MEDIA_PLUGIN: resolve(root, secret, 'missing-guidance.json'), FIXTURE_TOKEN: secret,
  });
  assert.match(stderr, /^Studio could not start\. ERR-[\dA-F-]+ ENOENT:.*missing-guidance\.json/m);
  assert.ok(!stderr.includes(secret));
  assert.doesNotMatch(stderr, /^\s+at /m);
});

test('startup gives data directory guidance when its directory cannot be created', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-data-path-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const file = resolve(root, 'not-a-directory');
  await writeFile(file, '');
  const stderr = await failedSourceStartup(file);
  assert.match(stderr, /^Studio could not start\. Check that the data directory is writable and unused\. ERR-[\dA-F-]+ EEXIST:/m);
});

async function failedSourceStartup(root: string, environment?: NodeJS.ProcessEnv) {
  const child = sourceServer(root, environment);
  const closed = once(child, 'close');
  const deadline = setTimeout(() => child.kill('SIGKILL'), sourceStartupLimit);
  assert.ok(child.stderr);
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  try {
    const [code] = await closed;
    assert.equal(code, 1, stderr);
    return stderr;
  } finally { clearTimeout(deadline); }
}

test('startup rolls back the listener and data lock when descriptor publication fails', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-rollback-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const descriptor = resolve(root, 'mcp.json');
  await mkdir(descriptor);
  const port = await bindPort();
  // Keep the subprocess alive so process exit cannot close the listener or release the SQLite lock.
  const child = sourceServer(root, { SANAA_PORT: String(port) }, { keepAlive: true });
  const exits = once(child, 'exit');
  const deadline = setTimeout(() => child.kill('SIGKILL'), sourceStartupLimit);
  try {
    await startupFailed(child);
    assert.deepEqual((await readdir(root)).filter(name => name.startsWith('mcp.json')), ['mcp.json']);
    await access(descriptor);
    assert.equal(child.exitCode, null);
    assert.equal(await bindPort(port), port);
    const release = acquireSqliteLock(resolve(root, 'server-lock.sqlite'));
    release();
  } finally {
    if (child.connected) child.disconnect();
    await exits;
    clearTimeout(deadline);
  }
  assert.equal(child.exitCode, 1);
});

async function startupFailed(child: ReturnType<typeof spawn>) {
  assert.ok(child.stderr);
  const stderr = createInterface({ input: child.stderr });
  for await (const line of stderr) if (line.startsWith('Studio could not start.')) return;
  throw new Error('The server exited without reporting the startup failure.');
}

async function bindPort(port = 0) {
  const server = createServer();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  await once(server, 'close');
  assert.ok(address && typeof address !== 'string');
  return address.port;
}

test('failed composition closes its database and upload staging', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-compose-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const close = context.mock.method(DatabaseSync.prototype, 'close');
  const mediaPlugin = resolve(root, 'missing-plugin.json');
  await assert.rejects(compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, mediaPlugin }), { code: 'ENOENT', path: mediaPlugin });
  assert.equal(close.mock.callCount(), 1);
  const db = close.mock.calls[0]?.this;
  assert.ok(db instanceof DatabaseSync);
  assert.equal(db.isOpen, false);
  await assert.rejects(access(resolve(root, 'uploads')), { code: 'ENOENT' });
});

test('blank engine paths use the managed engine catalog', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-engine-paths-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const engines = ['photocraft', 'lightcraft', 'pdfcraft', 'soundcraft', 'texturecraft', 'vectorcraft', 'materialcraft', 'effectcraft', 'deckcraft', 'filmcraft', 'anicraft', 'figcraft', 'designcraft'];
  const environment = Object.fromEntries(engines.map((id, index) => ['SANAA_' + id.toUpperCase() + '_PATH', index % 2 === 0 ? '' : '  ']));
  const child = sourceServer(root, environment);
  const exits = once(child, 'exit');
  try {
    const address = await ready(child, sourceStartupLimit);
    const response = await fetch(address + '/api/modules');
    const catalog = moduleListing.array().parse(await response.json());
    for (const id of engines) {
      const engine = catalog.find(module => module.id === id)?.engine;
      assert.ok(engine, id);
      assert.ok(['absent', 'unavailable_platform'].includes(engine.state), id + ': ' + engine.state);
    }
  } finally {
    child.kill('SIGTERM');
    await exits;
  }
});

// HOME is the test's own folder, so no run reads or writes this account's CLI settings.
function sourceServer(root: string, environment: NodeJS.ProcessEnv = {}, { keepAlive = false, preloaded }: { keepAlive?: boolean; preloaded?: string } = {}) {
  const scripts = [keepAlive ? 'process.on("message", () => {})' : undefined, preloaded].filter(script => script !== undefined);
  const preload = scripts.flatMap(script => ['--import', 'data:text/javascript,' + encodeURIComponent(script)]);
  return spawn(process.execPath, ['--conditions=@sanaa/source', '--import', 'tsx', ...preload, 'apps/server/src/main.ts'], {
    stdio: ['ignore', 'pipe', 'pipe', ...(keepAlive ? ['ipc' as const] : [])],
    env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root, SANAA_DATA_DIR: root, SANAA_OPEN_BROWSER: '0', ...environment },
  });
}

function ready(child: ReturnType<typeof spawn>, limit = 10_000) {
  return new Promise<string>((resolve, reject) => {
    const lines = createInterface({ input: child.stdout! });
    let diagnostic = '';
    child.stderr!.on('data', data => { diagnostic = (diagnostic + String(data)).slice(-2000); });
    const timer = setTimeout(() => reject(new Error('No readiness response from the server: ' + diagnostic)), limit);
    child.once('exit', () => { clearTimeout(timer); lines.close(); reject(new Error(diagnostic || 'Server exited before readiness.')); });
    lines.on('line', line => {
      if (!line.startsWith('SANAA_READY ')) return;
      clearTimeout(timer);
      resolve(line.slice(12));
    });
  });
}

async function verifyUi(address: string) {
  for (const route of ['/library', '/canvas/some-artboard', '/video', '/chat', '/settings', '/appearance', '/memory', '/activity']) {
    const reply = await fetch(address + route);
    assert.equal(reply.status, 200, 'History route resolves: ' + route);
    assert.match(await reply.text(), /<title>Sanaa Studio<\/title>/, 'The built renderer is served.');
  }
}
async function verifyChat(address: string) {
  const chat = await fetch(address + '/api/chat', {
    method: 'POST', body: JSON.stringify({ message: 'trim footage' }),
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(chat.status, 200, 'The dock can start a local run.');
  const reply = await chat.text();
  assert.match(reply, /event: text/, 'The worker publishes text through the SSE transport.');
  assert.match(reply, /video\.trim/, 'The separate worker searches the server tool catalog.');
  assert.match(reply, /event: end/, 'The dock run reaches a terminal event.');
}

async function verifyDiagnosticsInput(address: string) {
  const response = await fetch(address + '/api/tools/call', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'diagnostics.memory.get', input: { panelOpen: 'yes' } }),
  });
  const result = await response.json() as { ok: boolean; code?: string };
  assert.equal(result.ok, false);
  assert.equal(result.code, 'invalid_input', 'The compiled read tool validates the dialog flag without sampling processes.');
}
