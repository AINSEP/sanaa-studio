import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';

test('compiled loopback host serves history routes and delegates dock runs to its MCP-only worker', async context => {
  const entry = resolve('apps/server/dist/server.mjs');
  const installed = await access(entry).then(() => true, () => false);
  if (!installed) { context.skip('Run the serial build before the compiled smoke check.'); return; }
  const root = await mkdtemp(resolve('.cache', 'sanaa-bundle-'));
  const child = spawn(process.execPath, ['--optimize-for-size', entry], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, SANAA_DATA_DIR: root },
  });
  const exits = once(child, 'exit');
  try {
    const address = await ready(child);
    await verifyUi(address);
    if (child.pid !== undefined) await verifyDiagnostics(address, child.pid);
    await verifyChat(address);
  } finally {
    child.kill('SIGTERM');
    const deadline = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exits;
    clearTimeout(deadline);
    await rm(root, { recursive: true, force: true });
  }
});

function ready(child: ReturnType<typeof spawn>) {
  return new Promise<string>((resolve, reject) => {
    const lines = createInterface({ input: child.stdout! });
    let diagnostic = '';
    child.stderr!.on('data', data => { diagnostic = (diagnostic + String(data)).slice(-2000); });
    const timer = setTimeout(() => reject(new Error('No readiness response from the compiled server: ' + diagnostic)), 10_000);
    child.once('exit', () => { clearTimeout(timer); lines.close(); reject(new Error(diagnostic || 'Compiled server exited before readiness.')); });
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
  const bootstrap = await fetch(address + '/api/session', { headers: { 'x-sanaa-session': 'studio' } });
  const { token } = await bootstrap.json() as { token: string };
  const chat = await fetch(address + '/api/chat', {
    method: 'POST', body: JSON.stringify({ message: 'trim footage' }),
    headers: { 'x-sanaa-owner': token, 'content-type': 'application/json' },
  });
  assert.equal(chat.status, 200, 'The dock can start a local run.');
  const reply = await chat.text();
  assert.match(reply, /event: text/, 'The worker publishes text through the SSE transport.');
  assert.match(reply, /video\.trim/, 'The separate worker searches the server tool catalog.');
  assert.match(reply, /event: end/, 'The dock run reaches a terminal event.');
}

async function verifyDiagnostics(address: string, serverPid: number) {
  const { token } = await (await fetch(address + '/api/session', { headers: { 'x-sanaa-session': 'studio' } })).json() as { token: string };
  const response = await fetch(address + '/api/tools/call', {
    method: 'POST', headers: { 'x-sanaa-owner': token, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'diagnostics.memory.get', input: {} }),
  });
  const result = await response.json() as { ok: boolean; value?: { rows: { pid: number; group: string }[] } };
  assert.ok(result.ok, 'Standalone Memory gives a typed snapshot.');
  assert.equal(result.value?.rows.find(row => row.pid === serverPid)?.group, 'app');
}
