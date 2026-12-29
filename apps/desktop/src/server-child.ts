import type { ErrorReporter } from '@jini-ai/core/errors/reporter';
import { nodeSpawnPort } from '@jini-ai/node-adapters/process';
import { createChildExitSignal, createNodeIpcChannel } from '@jini-ai/sidecar/supervisor/node';
import { EventEmitter, on } from 'node:events';
import { join } from 'node:path';
import { craftEnginePaths, desktopUpdateChannel, desktopUpdateRequest, type DesktopUpdateRequest } from '@sanaa/contracts';
import { z } from 'zod';

const local = z.string().regex(/^http:\/\/127\.0\.0\.1:\d+$/);
const handoff = z.strictObject({ type: z.literal('sanaa.ready'), address: local, cookie: z.string().regex(/^sanaa_owner=[0-9a-f]{64}$/) });

type ServerLaunch = { exec: string; entry: string; studio: string; agent: string; data: string; path: string };

type ServerReady = z.output<typeof handoff>;
type ServerExit = { code: number | null; signal: NodeJS.Signals | null };

class ServerChildEvents extends EventEmitter {
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;

  reportExit({ code, signal }: ServerExit) {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }
}

/**
 * The program that runs the server. Electron's Linux binary loads the system's GLib into its process, which crashes
 * sharp's own copy (electron#46323), so Linux runs the server on a real Node: the one staged into the package, or the
 * one pnpm runs on in a source checkout. macOS and Windows use Electron's.
 */
export function serverExecutable(required: { packaged: boolean; resources: string; execPath: string },
  { platform = process.platform, env = process.env }: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {}): string {
  if (platform !== 'linux') return required.execPath;
  return required.packaged ? join(required.resources, 'payload', 'node') : env.npm_node_execpath ?? required.execPath;
}

type UpdateChannel = {
  handle(request: DesktopUpdateRequest): Promise<object>;
  reporter: Pick<ErrorReporter, 'describe' | 'record'>;
};

export function spawnServer(required: ServerLaunch, updates?: UpdateChannel) {
  const process = nodeSpawnPort({ command: required.exec, args: ['--optimize-for-size', required.entry] },
    { env: serverEnvironment(required), windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  const child = new ServerChildEvents();
  const ipc = updates && createNodeIpcChannel({ peer: process }, {
    channel: desktopUpdateChannel, reporter: updates.reporter,
    handle: message => updates.handle(desktopUpdateRequest.parse(message)),
  });
  const stop = () => stopServer(process);
  const closed = ({ code, signal }: ServerExit) => {
    ipc?.dispose({});
    child.reportExit({ code, signal });
    child.emit('close', code, signal);
  };
  createChildExitSignal({ child: process }).onExit({ listener: closed });
  process.once('error', () => closed({ code: 1, signal: null }));
  const ready = awaitReady(process).catch(error => { stop(); throw error; });
  return { ready, child, stop };
}

async function awaitReady(child: ReturnType<typeof nodeSpawnPort>) {
  const messages = on(child, 'message', { signal: AbortSignal.timeout(15_000), close: ['exit'] });
  for await (const [message] of messages) {
    const value = parseReady(message);
    if (value) return value;
  }
  throw new Error('The Studio server stopped before it was ready.');
}

function stopServer(child: ReturnType<typeof nodeSpawnPort>) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (child.connected) child.disconnect();
  else child.kill('SIGTERM');
  const force = setTimeout(() => child.kill('SIGKILL'), 7_000);
  force.unref();
  child.once('exit', () => clearTimeout(force));
}

function parseReady(message: unknown): ServerReady | undefined {
  const found = handoff.safeParse(message);
  return found.success ? found.data : undefined;
}

/**
 * The environment for the server child: an allowlist, so unrelated desktop variables never leak in. Every Craft
 * engine override the desktop received is forwarded under the same name the server reads.
 */
export function serverEnvironment(required: Omit<ServerLaunch, 'exec' | 'entry'>, parent: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    ELECTRON_RUN_AS_NODE: '1', PATH: required.path, SANAA_DATA_DIR: required.data,
    SANAA_STUDIO_DIR: required.studio, SANAA_AGENT_ENTRY: required.agent, SANAA_DESKTOP_PID: String(process.pid),
    ...traceEnvironment(parent), OPENCODE_BIN: parent.OPENCODE_BIN,
    XDG_DATA_HOME: parent.XDG_DATA_HOME, XDG_CONFIG_HOME: parent.XDG_CONFIG_HOME,
  };
  for (const [, variable] of craftEnginePaths) {
    const value = parent[variable];
    if (value !== undefined) environment[variable] = value;
  }
  return environment;
}

function traceEnvironment(parent: NodeJS.ProcessEnv) {
  const { SANAA_TRACE_PATH, SANAA_TRACE_SCENARIO, SANAA_TRACE_COMMIT } = parent;
  return SANAA_TRACE_PATH ? { SANAA_TRACE_PATH, SANAA_TRACE_SCENARIO, SANAA_TRACE_COMMIT } : {};
}
