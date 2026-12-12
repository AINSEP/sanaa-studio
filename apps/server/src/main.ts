import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, resolve } from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import type { Invocation } from '@sanaa/contracts';
import { createAgentClient } from '@sanaa/chat-agent';
import { openSqliteTrace } from '@sanaa/trace-sqlite';
import { acquireSqliteLock } from './adapters/sql/node-driver.js';
import { commandGuidance } from './adapters/jini/command-surface.js';
import { compose } from './composition/index.js';
import { moduleCatalog, productionPdfEngine } from './composition/modules.js';
import { createErrors } from './errors.js';
import { localAccessGuidance } from './studio-tools.js';
import { route } from './http/router.js';
import { localAccessPolicy } from './http/access.js';
import { createOwnerSession, type OwnerSession } from './http/owner-session.js';
import { openBrowser } from './http/open-browser.js';
import { closeInOrder } from './lifecycle.js';

const enginePath = z.preprocess(value => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().min(1).optional());

const env = z.object({
  SANAA_DATA_DIR: z.string().min(1).optional(), SANAA_STUDIO_DIR: z.string().min(1).optional(), SANAA_AGENT_ENTRY: z.string().min(1).optional(),
  SANAA_OPEN_BROWSER: z.enum(['0', '1']).default('1'),
  SANAA_PORT: z.coerce.number().int().min(0).max(65535).default(0), SANAA_DESKTOP_PID: z.coerce.number().int().positive().optional(),
  SANAA_MEDIA_PLUGIN: z.string().min(1).optional(), PATH: z.string().default(''), Path: z.string().optional(),
  SANAA_DEV_MODULES: z.string().max(200).optional(),
  /** An absolute path to photocraft-cli. When set, Sanaa uses only this program for PhotoCraft. */
  SANAA_PHOTOCRAFT_PATH: enginePath,
  SANAA_LIGHTCRAFT_PATH: enginePath,
  SANAA_PDFCRAFT_PATH: enginePath,
  SANAA_SOUNDCRAFT_PATH: enginePath,
  SANAA_TEXTURECRAFT_PATH: enginePath,
  SANAA_VECTORCRAFT_PATH: enginePath,
  SANAA_MATERIALCRAFT_PATH: enginePath,
  SANAA_FILMCRAFT_PATH: enginePath,
  SANAA_ANICRAFT_PATH: enginePath,
  SANAA_FIGCRAFT_PATH: z.string().min(1).optional(),
  SANAA_DESIGNCRAFT_PATH: z.string().min(1).optional(),
  SANAA_TRACE_PATH: z.string().refine(isAbsolute, 'SANAA_TRACE_PATH must be absolute').optional(),
  SANAA_TRACE_SCENARIO: z.string().regex(/^[\w.-]{1,64}$/).default('default'),
  SANAA_TRACE_COMMIT: z.string().regex(/^[\w.-]{1,64}$/).default('unknown'),
  SANAA_EFFECTCRAFT_PATH: enginePath,
  SANAA_DECKCRAFT_PATH: enginePath,
});
const token = () => randomBytes(32).toString('hex');
const file = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));
// Development modules (SANAA_DEV_MODULES=fixture) load only when the server runs from source, never in a build.
const fromSource = import.meta.url.endsWith('.ts');

type StartupResources = {
  trace?: Awaited<ReturnType<typeof openTrace>>;
  agent?: ReturnType<typeof createAgentClient>;
  host?: Awaited<ReturnType<typeof compose>>;
  server?: ReturnType<typeof createServer>;
  descriptor?: string;
  closing?: Promise<void>;
};

async function main() {
  const config = env.parse(process.env);
  const root = resolve(config.SANAA_DATA_DIR ?? '.sanaa');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const resources: StartupResources = {};
  // SQLite migrations already serialize, but two servers must not share staging, jobs, or desktop state.
  const lock = await acquire(root);
  try {
    await start({ config, root, resources });
    const stop = () => { void shutdown(resources, lock).then(() => process.exit(0), () => process.exit(1)); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    if (process.connected) process.once('disconnect', stop);
  } catch (error) {
    await shutdown(resources, lock).catch(() => undefined);
    throw error;
  }
}

async function start({ config, root, resources }: { config: z.output<typeof env>; root: string; resources: StartupResources }) {
  let address = '';
  const ownerSession = createOwnerSession();
  const recovery = (caller: Invocation['caller']) => {
    const link = announcePairing({ config, address, ownerSession });
    if (caller === 'agent' && link && config.SANAA_OPEN_BROWSER === '1') openBrowser(link);
  };
  const entry = resolve(config.SANAA_AGENT_ENTRY ?? file('../../agent/dist/agent.mjs'));
  const trace = resources.trace = await openTrace(config);
  const agent = resources.agent = createAgentClient({ execPath: process.execPath, entry, cwd: dirname(entry), electron: Boolean(process.versions.electron),
    state: resolve(root, 'agent-state'), endpoint: () => address + '/mcp', commandGuidance: commandGuidance + '\n\n' + localAccessGuidance, trace: traceSettings(config),
    observability: trace?.observability });
  const host = resources.host = await composeHost({ config, root, agent, trace, recovery });
  await listen({ host, config, root, resources, ownerSession, bound: value => { address = value; } });
}

type Composed = { config: z.output<typeof env>; root: string; agent: ReturnType<typeof createAgentClient>; trace?: Awaited<ReturnType<typeof openTrace>>; recovery(caller: Invocation['caller']): void };

async function composeHost({ config, root, agent, trace, recovery }: Composed) {
  const windows = process.platform === 'win32';
  const path = config.PATH || config.Path || '';
  const locations = { root, windows, mediaPath: path, paths: {
    photocraft: config.SANAA_PHOTOCRAFT_PATH,
    lightcraft: config.SANAA_LIGHTCRAFT_PATH,
    pdfcraft: config.SANAA_PDFCRAFT_PATH,
    soundcraft: config.SANAA_SOUNDCRAFT_PATH,
    texturecraft: config.SANAA_TEXTURECRAFT_PATH,
    effectcraft: config.SANAA_EFFECTCRAFT_PATH,
    deckcraft: config.SANAA_DECKCRAFT_PATH,
    vectorcraft: config.SANAA_VECTORCRAFT_PATH,
    materialcraft: config.SANAA_MATERIALCRAFT_PATH,
    filmcraft: config.SANAA_FILMCRAFT_PATH,
    anicraft: config.SANAA_ANICRAFT_PATH,
    figcraft: config.SANAA_FIGCRAFT_PATH,
    designcraft: config.SANAA_DESIGNCRAFT_PATH,
  } };
  const pdf = productionPdfEngine(locations);
  return compose({ root, parentPid: config.SANAA_DESKTOP_PID ?? process.pid, pid: process.pid,
    path, windows,
    voiceSource: file('./voice-speech-helper.swift'), mediaPlugin: config.SANAA_MEDIA_PLUGIN ?? file('./ffmpeg-guidance.json'), agent,
    observability: trace?.observability, onLocalAccessLocked: recovery,
    pdfLaunch: pdf.launch,
    modules: await moduleCatalog(fromSource ? config.SANAA_DEV_MODULES : undefined, locations, pdf) });
}

function traceSettings(config: z.output<typeof env>) {
  return config.SANAA_TRACE_PATH ? { path: config.SANAA_TRACE_PATH, scenario: config.SANAA_TRACE_SCENARIO, commit: config.SANAA_TRACE_COMMIT } : undefined;
}

async function openTrace(config: z.output<typeof env>) {
  const settings = traceSettings(config);
  if (!settings) return undefined;
  return openSqliteTrace({ settings }, { onFailure: reportTraceFailure });
}

function reportTraceFailure(error: unknown) {
  // Never the message: it may hold user content.
  process.stderr.write(JSON.stringify({ event: 'trace-failure', name: error instanceof Error ? error.name : 'Error' }) + '\n');
}

async function acquire(root: string) {
  // The OS releases the SQLite lock when the server dies, even if shutdown never runs.
  const release = acquireSqliteLock(resolve(root, 'server-lock.sqlite'));
  try {
    const marker = resolve(root, 'server.pid');
    const legacyPid = await readFile(marker, 'utf8').catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw error;
    });
    if (legacyRunning(Number(legacyPid))) throw new Error('This data directory is already in use.');
    await rm(marker, { force: true });
    return async () => release();
  } catch (error) { release(); throw error; }
}

function legacyRunning(pid: number) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH'; }
}

async function listen(required: { host: Awaited<ReturnType<typeof compose>>; config: z.output<typeof env>; root: string; resources: StartupResources; ownerSession: OwnerSession; bound(address: string): void }) {
  const { host, config, root, resources, ownerSession } = required;
  const locked = await host.settings.localAccess() === 'locked';
  const mcpToken = token();
  const studio = resolve(config.SANAA_STUDIO_DIR ?? file('../../studio/dist'));
  let address = '';
  const server = resources.server = createServer({ requestTimeout: 35_000, headersTimeout: 10_000 }, (req, res) => {
    void route({ host, ownerSession, mcpToken, studio, address, access: localAccessPolicy }, req, res).catch(error => {
      host.errors.reporter.record({ error, operation: 'http.recover', step: 'Close interrupted request' });
      res.destroy();
    });
  });
  server.maxConnections = 48;
  server.listen(config.SANAA_PORT, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  if (bound === null || typeof bound === 'string') throw new Error('The loopback listener has no TCP address.');
  address = 'http://127.0.0.1:' + bound.port;
  required.bound(address);
  const descriptor = resolve(root, 'mcp.json');
  await publish({ descriptor, address, mcpToken });
  resources.descriptor = descriptor;
  announce({ config, address, ownerSession, locked });
}

type Launch = { config: z.output<typeof env>; address: string; ownerSession: OwnerSession };

function launchFromDesktop(config: Launch['config']) {
  return config.SANAA_DESKTOP_PID === process.ppid && process.connected;
}

function announce({ config, address, ownerSession, locked }: Launch & { locked: boolean }) {
  if (launchFromDesktop(config) && process.send) {
    process.send({ type: 'sanaa.ready', address, cookie: ownerSession.desktopCookie() });
  } else {
    const url = locked ? announcePairing({ config, address, ownerSession }) : address;
    if (config.SANAA_OPEN_BROWSER === '1' && url) openBrowser(url);
  }
  process.stdout.write('SANAA_READY ' + address + '\n');
}

function announcePairing({ config, address, ownerSession }: Launch) {
  if (launchFromDesktop(config)) return undefined;
  const link = ownerSession.pairingLink(address);
  process.stdout.write('SANAA_PAIR ' + link + '\n');
  return link;
}

async function publish(required: { descriptor: string; address: string; mcpToken: string }) {
  const temporary = required.descriptor + '.tmp';
  await writeFile(temporary, JSON.stringify({ url: required.address + '/mcp', headers: { Authorization: 'Bearer ' + required.mcpToken } }), { mode: 0o600 });
  await rename(temporary, required.descriptor);
}

void main().catch(error => {
  const errors = createErrors();
  const { errorId } = errors.reporter.record({ error, step: 'Start Studio', operation: 'server.start' });
  process.stderr.write('Studio could not start. Check that the data directory is writable and unused. ' + errorId + '\n');
  process.exitCode = 1;
});

function shutdown(resources: StartupResources, lock: () => Promise<void>) {
  const { server, host, agent, descriptor, trace } = resources;
  return resources.closing ??= closeInOrder([
    () => closeServer(server),
    () => agent?.stop(),
    () => descriptor ? rm(descriptor, { force: true }) : undefined,
    () => host?.close(),
    () => trace?.close(),
    lock,
  ]);
}

async function closeServer(server?: ReturnType<typeof createServer>) {
  if (!server) return;
  await new Promise<void>(resolve => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
