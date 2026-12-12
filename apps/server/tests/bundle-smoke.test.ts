import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { proxyStudio } from '../../desktop/src/proxy.js';
import { spawnServer } from '../../desktop/src/server-child.js';

test('compiled loopback host serves history routes and delegates dock runs to its MCP-only worker', async context => {
  const entry = resolve('apps/server/dist/server.mjs');
  const installed = await access(entry).then(() => true, () => false);
  if (!installed) { context.skip('Run the serial build before the compiled smoke check.'); return; }
  const root = await mkdtemp(resolve('.cache', 'sanaa-bundle-'));
  const child = spawn(process.execPath, ['--optimize-for-size', entry], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, SANAA_DATA_DIR: root, SANAA_OPEN_BROWSER: '0' },
  });
  const exits = once(child, 'exit');
  try {
    const { address, link } = await ready(child);
    const cookie = await pair(link);
    await verifyUi(address);
    await verifyDiagnosticsInput(address, cookie);
    await verifyChat(address, cookie);
  } finally {
    child.kill('SIGTERM');
    const deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exits;
    clearTimeout(deadline);
    await rm(root, { recursive: true, force: true });
  }
});

test('compiled host hands Electron its owner session over child IPC for the Studio proxy', async context => {
  const entry = resolve('apps/server/dist/server.mjs');
  const installed = await access(entry).then(() => true, () => false);
  if (!installed) { context.skip('Run the serial build before the compiled smoke check.'); return; }
  const root = await mkdtemp(resolve('.cache', 'sanaa-proxy-'));
  const child = spawnServer({ exec: process.execPath, entry, studio: resolve('apps/studio/dist'), agent: resolve('apps/agent/dist/agent.mjs'),
    data: root, path: process.env.PATH ?? '' });
  const exits = once(child.child, 'exit');
  try {
    const { address, cookie } = await child.ready;
    const request = new Request('sanaa://studio/api/tools/call', { method: 'POST', headers: {
      'x-sanaa-request': 'studio', 'content-type': 'application/json', cookie: 'sanaa_owner=not-owner',
    }, body: JSON.stringify({ id: 'chat.conversation.list', input: {} }) });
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

test('startup removes a dead legacy PID after acquiring the SQLite lock', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-stale-'));
  const marker = resolve(root, 'server.pid');
  const plugin = resolve('content/agent-plugin-overlays/ffmpeg-transcode/jini/guidance.json');
  await writeFile(marker, '2147483647');
  const child = spawn(process.execPath, ['--conditions=@sanaa/source', '--import', 'tsx', 'apps/server/src/main.ts'], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { SANAA_MEDIA_PLUGIN: plugin, PATH: process.env.PATH, SANAA_DATA_DIR: root, SANAA_OPEN_BROWSER: '0' },
  });
  const exits = once(child, 'exit');
  try {
    await ready(child);
    await assert.rejects(access(marker), { code: 'ENOENT' });
  } finally {
    child.kill('SIGTERM');
    await exits;
    await rm(root, { recursive: true, force: true });
  }
});

function ready(child: ReturnType<typeof spawn>) {
  return new Promise<{ address: string; link: string }>((resolve, reject) => {
    const lines = createInterface({ input: child.stdout! });
    let diagnostic = '';
    let link = '';
    child.stderr!.on('data', data => { diagnostic = (diagnostic + String(data)).slice(-2000); });
    const timer = setTimeout(() => reject(new Error('No readiness response from the compiled server: ' + diagnostic)), 10_000);
    child.once('exit', () => { clearTimeout(timer); lines.close(); reject(new Error(diagnostic || 'Compiled server exited before readiness.')); });
    lines.on('line', line => {
      if (line.startsWith('SANAA_PAIR ')) link = line.slice(11);
      if (!line.startsWith('SANAA_READY ')) return;
      clearTimeout(timer);
      resolve({ address: line.slice(12), link });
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
async function pair(link: string) {
  const response = await fetch(link, { redirect: 'manual' });
  assert.equal(response.status, 303);
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return cookie.split(';', 1)[0]!;
}

async function verifyChat(address: string, cookie: string) {
  const chat = await fetch(address + '/api/chat', {
    method: 'POST', body: JSON.stringify({ message: 'trim footage' }),
    headers: { cookie, 'x-sanaa-request': 'studio', 'content-type': 'application/json' },
  });
  assert.equal(chat.status, 200, 'The dock can start a local run.');
  const reply = await chat.text();
  assert.match(reply, /event: text/, 'The worker publishes text through the SSE transport.');
  assert.match(reply, /video\.trim/, 'The separate worker searches the server tool catalog.');
  assert.match(reply, /event: end/, 'The dock run reaches a terminal event.');
}

async function verifyDiagnosticsInput(address: string, cookie: string) {
  const response = await fetch(address + '/api/tools/call', {
    method: 'POST', headers: { cookie, 'x-sanaa-request': 'studio', 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'diagnostics.memory.get', input: { panelOpen: 'yes' } }),
  });
  const result = await response.json() as { ok: boolean; code?: string };
  assert.equal(result.ok, false);
  assert.equal(result.code, 'invalid_input', 'The compiled read tool validates the dialog flag without sampling processes.');
}
