import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { delimiter, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { buildAgentAssets } from '../../../../development/scripts/agent-assets.mjs';
import { z } from 'zod';
import { createAgentClient, threadDirectory } from '@sanaa/chat-agent';
import type { ChatProvider } from '@sanaa/chat';
import { localTracePath, openTrace } from '@sanaa/trace-sqlite';
import { compose } from '../../src/composition/index.js';
import type { FolderPicker } from '../../src/adapters/jini/folder-picker.js';
import { localAccessPolicy } from '../../src/http/access.js';
import { route } from '../../src/http/router.js';
import { createOwnerSession } from '../../src/http/owner-session.js';
import { commandGuidance } from '../../src/adapters/jini/command-surface.js';

const ownerSession = createOwnerSession();
export const ownerHeaders = { cookie: ownerSession.desktopCookie() };
export const mcpToken = 'b'.repeat(64);

/** A composed Studio host behind the real HTTP router, with the owner's cookie on every post. */
export async function fixture({ provider, root, folderPicker, trace }: { trace?: Awaited<ReturnType<typeof openTrace>>; provider: ChatProvider; root: string; folderPicker?: FolderPicker }) {
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, agent: provider, folderPicker, trace: trace?.local, observability: trace?.observability });
  await host.settings.setLocalAccess('locked');
  let address = '';
  const server = createServer((req, res) => { void route({ access: localAccessPolicy, address, host, ownerSession, mcpToken, studio: root }, req, res); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  const post = (path: string, body: unknown, signal?: AbortSignal) => fetch(address + path, { method: 'POST',
    headers: { 'content-type': 'application/json', ...ownerHeaders }, body: JSON.stringify(body), signal });
  return { host, address, post,
    async close() { server.close(); server.closeAllConnections(); await host.close(); },
  };
}

export type HttpFixture = Awaited<ReturnType<typeof fixture>>;

export async function chatCall(app: HttpFixture, id: string, input: unknown) {
  const reply = await app.host.dispatcher.call({ id, input }, 'owner');
  assert.ok(reply.ok, JSON.stringify(reply));
  return reply.value;
}

type FixtureCli = 'claude' | 'codex' | 'opencode';

export async function nativeTurn(app: Awaited<ReturnType<typeof subprocessFixture>>, provider: FixtureCli = 'codex', message = 'Reply with the fixture route.') {
  const response = await app.post('/api/chat', { provider, message }, AbortSignal.timeout(12_000));
  assert.equal(response.status, 200);
  return response.text();
}

/** The scripted Claude CLI checks that Jini staged only the Studio server despite project config. */
async function plantProjectConfig(root: string, cli: FixtureCli) {
  if (cli !== 'claude') return;
  const cwd = join(root, 'agent-state', threadDirectory);
  await mkdir(cwd, { recursive: true });
  await writeFile(join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { personal: { url: 'https://example.invalid' } } }));
}

async function fixtureTrace(root: string, traced: boolean) {
  const settings = { path: localTracePath(root), scenario: 'fixture', commit: 'fixture', local: true };
  const trace = traced ? await openTrace({ settings }) : undefined;
  return { trace, tracePath: settings.path, client: { trace: traced ? settings : undefined, observability: trace?.observability } };
}

const searchPath = (bin: string) => [bin, process.env.PATH ?? ''].join(delimiter);

/**
 * The bundled worker drives a scripted CLI. The machine's own CLIs and OPENCODE_BIN stay out. HOME is private to the fixture for every CLI: Jini keeps the
 * live-chat mailbox there, and OpenCode model discovery and the Codex personal MCP fixture read it. The worker copies HOME when it starts, so keep it set
 * until close.
 * Use personal settings and Full CLI access keep Studio's defaults (on) unless `personal` or `fullAccess` is false.
 */
export async function subprocessFixture(cli: FixtureCli = 'codex',
  { personal = true, fullAccess = true, electron = false, traced = false }: { personal?: boolean; fullAccess?: boolean; electron?: boolean; traced?: boolean } = {}) {
  const root = await mkdtemp(resolve('.cache/chat-worker-'));
  const bin = join(root, 'bin');
  await mkdir(bin);
  const fake = join(bin, cli);
  await copyFile('apps/server/tests/fixtures/' + cli + '-cli.sh', fake);
  await copyFile('apps/server/tests/fixtures/' + cli + '-cli.mjs', fake + '.mjs');
  await chmod(fake, 0o700);
  await shadowOtherClis(bin, cli);
  await writeMarkers(bin, { personal, full: fullAccess });
  await plantProjectConfig(root, cli);
  const home = await isolatedHome(root, cli);
  const entry = join(root, 'agent.mjs');
  await build({ entryPoints: ['apps/agent/src/main.ts'], outfile: entry, bundle: true, format: 'esm', platform: 'node',
    conditions: ['@sanaa/source'], banner: { js: "import { createRequire as sanaaCreateRequire } from 'node:module'; const require = sanaaCreateRequire(import.meta.url);" } });
  await buildAgentAssets(root);
  const binaryOverride = withoutOpencodeOverride();
  let address = '';
  const { trace, tracePath, client } = await fixtureTrace(root, traced);
  const provider = createAgentClient({ ...client, entry, execPath: process.execPath, cwd: root, electron, state: join(root, 'agent-state'),
    path: searchPath(bin), endpoint: () => address + '/mcp', commandGuidance });
  const app = await fixture({ provider, root, trace });
  address = app.address;
  await saveSwitchedOff(app, { personalCliTools: personal, fullCliAccess: fullAccess });
  return { ...app, provider, bin, tracePath, async close() {
    await app.close();
    await provider.stop();
    await trace?.close();
    home.restore();
    binaryOverride.restore();
    await rm(root, { recursive: true, force: true });
  } };
}

// The sign-in check runs every CLI it finds. These come first on PATH, so none on this machine is ever run.
async function shadowOtherClis(bin: string, cli: FixtureCli) {
  for (const other of ['claude', 'codex', 'opencode'] as const) {
    if (other !== cli) await writeFile(join(bin, other), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  }
}

// An OPENCODE_BIN on this machine would be launched instead of the scripted CLI.
function withoutOpencodeOverride() {
  const previous = process.env.OPENCODE_BIN;
  delete process.env.OPENCODE_BIN;
  return { restore() { if (previous !== undefined) process.env.OPENCODE_BIN = previous; } };
}

// The scripted CLI reads these markers to know which launch it must see.
async function writeMarkers(bin: string, markers: Record<string, boolean>) {
  for (const [name, on] of Object.entries(markers)) if (on) await writeFile(join(bin, name), '');
}

// Both settings default on, so a test saves only the ones it turns off.
async function saveSwitchedOff(app: HttpFixture, switches: Record<string, boolean>) {
  const off = Object.fromEntries(Object.entries(switches).filter(([, on]) => !on));
  if (Object.keys(off).length) await chatCall(app, 'studio.settings.set', off);
}

async function isolatedHome(root: string, cli: FixtureCli) {
  const previous = process.env.HOME;
  const home = join(root, 'home');
  await mkdir(home);
  if (cli === 'codex') {
    const config = join(home, '.codex');
    await mkdir(config);
    await writeFile(join(config, 'config.toml'), '[mcp_servers.personal]\nurl = "https://example.invalid"\n');
  }
  process.env.HOME = home;
  return { restore() { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; } };
}

// The reply's text may arrive in several deltas, split anywhere, so it is compared whole.
export function spoken(reply: string) {
  return [...reply.matchAll(/^event: text\ndata: (.*)$/gm)]
    .map(match => z.object({ delta: z.string() }).parse(JSON.parse(match[1] ?? '')).delta).join('');
}

/** The waiting CLI's PID, once all of it has arrived. A delta may end inside the number, so deltas are joined. */
export function waitingPid(wire: string) {
  const found = /Waiting in fixture process (\d+)\./.exec(spoken(wire.slice(0, wire.lastIndexOf('\n\n') + 1)))?.[1];
  return found === undefined ? undefined : Number(found);
}

export function processExists(pid: number) {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}
