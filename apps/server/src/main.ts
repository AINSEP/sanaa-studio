import { listProcessUsage } from '@jini-ai/platform/process';
import { createNodeIpcChannel } from '@jini-ai/sidecar/supervisor/node';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, resolve } from 'node:path';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { z } from 'zod';
import { craftEnginePaths, desktopUpdateChannel, type CraftEnginePathVariable, type Invocation, type DesktopUpdateRequest } from '@sanaa/contracts';
import { createAgentClient } from '@sanaa/chat-agent';
import { localTracePath, openTrace as openTraceFile } from '@sanaa/trace-sqlite';
import { lockDataRoot } from './adapters/sql/database.js';
import { pageEventsHandler } from './adapters/jini/page-events.js';
import { publishMcpDescriptor } from './adapters/jini/mcp-descriptor.js';
import { commandGuidance } from './adapters/jini/command-surface.js';
import { compose } from './composition/index.js';
import { moduleCatalog, productionPdfEngine } from './composition/modules.js';
import { reportStartupFailure, DataDirectoryError } from './errors.js';
import { localAccessGuidance } from './studio-tools.js';
import { route } from './http/router.js';
import { localAccessPolicy } from './http/access.js';
import { createOwnerSession, type OwnerSession } from './http/owner-session.js';
import { openBrowser } from './http/open-browser.js';
import { observabilityRoutes } from './adapters/jini/observability.js';
import { readAgentProcesses } from './memory.js';
import { appVersion } from './version.js';
import { closeInOrder } from './lifecycle.js';

const enginePath = z.preprocess(value => typeof value === 'string' && value.trim() === '' ? undefined : value, z.string().min(1).optional());
const enginePathFields = Object.fromEntries(craftEnginePaths.map(([, variable]) => [variable, enginePath] as const)) as
  Record<CraftEnginePathVariable, typeof enginePath>;

const env = z.object({
  SANAA_DATA_DIR: z.string().min(1).optional(), SANAA_STUDIO_DIR: z.string().min(1).optional(), SANAA_AGENT_ENTRY: z.string().min(1).optional(),
  SANAA_OPEN_BROWSER: z.enum(['0', '1']).default('1'),
  SANAA_PORT: z.coerce.number().int().min(0).max(65535).default(0), SANAA_DESKTOP_PID: z.coerce.number().int().positive().optional(),
  SANAA_MEDIA_PLUGIN: z.string().min(1).optional(), PATH: z.string().default(''), Path: z.string().optional(),
  SANAA_DEV_MODULES: z.string().max(200).optional(),
  /** An absolute path to the engine executable. When set, Sanaa uses only this program for that engine. */
  ...enginePathFields,
  /** Test hosts only: `1` lets the agent answer its own approval cards. Off by default, so normal use waits for the owner. */
  SANAA_TEST_AGENT_SELF_APPROVAL: z.enum(['0', '1']).default('0'),
  SANAA_TRACE_PATH: z.string().refine(isAbsolute, 'SANAA_TRACE_PATH must be absolute').optional(),
  SANAA_TRACE_SCENARIO: z.string().regex(/^[\w.-]{1,64}$/).default('default'),
  SANAA_TRACE_COMMIT: z.string().regex(/^[\w.-]{1,64}$/).default('unknown'),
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
  const resources: StartupResources = {};
  const lock = await prepareDataDirectory(root);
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

async function prepareDataDirectory(root: string) {
  // SQLite migrations already serialize, but two servers must not share staging, jobs, or desktop state.
  try {
    await mkdir(root, { recursive: true, mode: 0o700 });
    return await acquire(root);
  } catch (error) {
    throw new DataDirectoryError({ cause: error });
  }
}

async function start({ config, root, resources }: { config: z.output<typeof env>; root: string; resources: StartupResources }) {
  let address = '';
  const ownerSession = createOwnerSession();
  const recovery = (caller: Invocation['caller']) => {
    const link = announcePairing({ config, address, ownerSession });
    if (caller === 'agent' && link && config.SANAA_OPEN_BROWSER === '1') openBrowser(link);
  };
  const sourceAgent = fromSource && config.SANAA_AGENT_ENTRY === undefined;
  const entry = resolve(config.SANAA_AGENT_ENTRY ?? file(sourceAgent ? '../../agent/src/main.ts' : '../../agent/dist/agent.mjs'));
  const settings = traceSettings(config, root);
  const trace = resources.trace = await openTrace(settings, () =>
    readAgentProcesses({ workerPid: () => resources.agent?.workerPid(), listProcesses: listProcessUsage }));
  const agent = resources.agent = createAgentClient({ execPath: process.execPath, entry, cwd: dirname(entry), electron: Boolean(process.versions.electron),
    ...(sourceAgent ? { nodeArgs: ['--conditions=@sanaa/source', '--import', 'tsx'] } : {}),
    state: resolve(root, 'agent-state'), endpoint: () => address + '/mcp', commandGuidance: commandGuidance + '\n\n' + localAccessGuidance
      + '\n\nFor questions about the workspace, load sanaa/sanaa-studio with load_agent_plugin. For a Craft edit, first load sanaa/craft-modules without a skill to get the router.',
    // Without a working SQLite driver the server has no trace, and the worker, on the same runtime, skips it too.
    ...(trace ? { trace: settings } : {}),
    observability: trace?.observability });
  const host = resources.host = await composeHost({ config, root, agent, trace, recovery });
  await listen({ host, config, root, resources, ownerSession, bound: value => { address = value; } });
}

type Composed = { config: z.output<typeof env>; root: string; agent: ReturnType<typeof createAgentClient>; trace?: Awaited<ReturnType<typeof openTrace>>; recovery(caller: Invocation['caller']): void };

async function composeHost({ config, root, agent, trace, recovery }: Composed) {
  const windows = process.platform === 'win32';
  const path = config.PATH || config.Path || '';
  const locations = { root, windows, mediaPath: path, paths: Object.fromEntries(craftEnginePaths.map(([engine, variable]) => [engine, config[variable]] as const)) };
  const pdf = productionPdfEngine(locations);
  const mediaPlugin = config.SANAA_MEDIA_PLUGIN ?? file(fromSource
    ? '../../../content/agent-plugin-overlays/ffmpeg-transcode/jini/guidance.json' : './ffmpeg-guidance.json');
  return compose({ root, parentPid: config.SANAA_DESKTOP_PID ?? process.pid, pid: process.pid,
    path, windows, desktopUpdates: desktopUpdates(config),
    voiceSource: file('./voice-speech-helper.swift'), mediaPlugin, agent,
    bundledSkillsRoot: file(fromSource ? '../../../content/agent-plugins' : './agent-plugins'),
    textFonts: fromSource ? undefined : file('./fonts'),
    observability: trace?.observability, trace: trace?.local, onLocalAccessLocked: recovery, agentSelfApproval: config.SANAA_TEST_AGENT_SELF_APPROVAL === '1',
    pdfLaunch: pdf.launch,
    modules: editors => moduleCatalog(fromSource ? config.SANAA_DEV_MODULES : undefined, { ...locations, editors }, pdf) });
}

/** Tracing is on by default into the data directory; SANAA_TRACE_PATH names an explicit dev/test trace instead. */
function traceSettings(config: z.output<typeof env>, root: string) {
  const tags = { scenario: config.SANAA_TRACE_SCENARIO, commit: config.SANAA_TRACE_COMMIT };
  return config.SANAA_TRACE_PATH ? { path: config.SANAA_TRACE_PATH, ...tags } : { path: localTracePath(root), ...tags, local: true, appVersion, role: 'server' };
}

function openTrace(settings: ReturnType<typeof traceSettings>, agentProcesses: () => ReturnType<typeof readAgentProcesses>) {
  return openTraceFile({ settings }, { onFailure: reportTraceFailure, sampling: { agentProcesses } });
}

function reportTraceFailure(error: unknown) {
  // Never the message: it may hold user content.
  process.stderr.write(JSON.stringify({ event: 'trace-failure', name: error instanceof Error ? error.name : 'Error' }) + '\n');
}

async function acquire(root: string) {
  // The OS releases the SQLite lock when the server dies, even if shutdown never runs.
  const release = lockDataRoot(resolve(root, 'server-lock.sqlite'));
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

/** Node counts the whole request body against this, and a large video read from a slow drive takes minutes. */
const uploadPatienceMs = 15 * 60_000;

async function listen(required: { host: Awaited<ReturnType<typeof compose>>; config: z.output<typeof env>; root: string; resources: StartupResources; ownerSession: OwnerSession; bound(address: string): void }) {
  const { host, config, root, resources, ownerSession } = required;
  const locked = await host.settings.localAccess() === 'locked';
  const mcpToken = token();
  const studio = resolve(config.SANAA_STUDIO_DIR ?? file('../../studio/dist'));
  let address = '';
  const pageEvents = pageEventsHandler({ observability: host.errors.observability, signals: resources.trace?.signals }, host.usage);
  const diagnostics = resources.trace?.local && observabilityRoutes(resources.trace.local);
  const server = resources.server = createServer({ requestTimeout: uploadPatienceMs, headersTimeout: 10_000 }, (req, res) => {
    void route({ host, ownerSession, mcpToken, studio, address, access: localAccessPolicy, pageEvents, diagnostics }, req, res).catch(error => {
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
  await publishMcpDescriptor({ descriptor, address, mcpToken });
  resources.descriptor = descriptor;
  announce({ config, address, ownerSession, locked });
}

type Launch = { config: z.output<typeof env>; address: string; ownerSession: OwnerSession };

function launchFromDesktop(config: Launch['config']) {
  return config.SANAA_DESKTOP_PID === process.ppid && process.connected;
}

function desktopUpdates(config: Launch['config']) {
  if (!launchFromDesktop(config)) return undefined;
  const ipc = createNodeIpcChannel({ peer: {
    get connected() { return process.connected; },
    send: (message, callback) => process.send?.(message, undefined, undefined, callback) ?? false,
    on: process.on.bind(process), removeListener: process.removeListener.bind(process),
  } }, { channel: desktopUpdateChannel, timeoutMs: 20_000 });
  return (payload: DesktopUpdateRequest) => ipc.request({ payload });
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

void main().catch(error => {
  reportStartupFailure(error);
  process.exitCode = 1;
});

function shutdown(resources: StartupResources, lock: () => Promise<void>) {
  const { server, host, agent, descriptor, trace } = resources;
  return resources.closing ??= closeInOrder([
    () => closeServer(server),
    () => host?.close(),
    () => agent?.stop(),
    () => descriptor ? rm(descriptor, { force: true }) : undefined,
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
