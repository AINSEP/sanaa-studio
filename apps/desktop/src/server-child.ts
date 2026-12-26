import { createNodeSidecarLauncher } from '@jini-ai/desktop-host';
import { createChildExitSignal } from '@jini-ai/sidecar/supervisor/node';
import { EventEmitter } from 'node:events';
import { craftEnginePaths } from '@sanaa/contracts';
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

export function spawnServer(required: ServerLaunch): {
  child: ServerChildEvents;
  ready: Promise<ServerReady>;
  stop(): void;
} {
  const child = new ServerChildEvents();
  const launch = createNodeSidecarLauncher({}).launchIpc({
    command: required.exec, args: ['--optimize-for-size', required.entry], env: serverEnvironment(required),
    readyTimeoutMs: 15_000, inheritStderr: true, parseReady,
  });
  const ready = launch.then(server => {
    server.process.onExit({ listener: result => child.reportExit(result) });
    return server.ready;
  });
  void launch.then(server => {
    createChildExitSignal({ child: server }).onExit({ listener: ({ code, signal }) => { child.emit('close', code, signal); } });
  }, () => {
    // A server that never started has already ended, so quitting has nothing to wait for.
    child.exitCode = 1;
    child.emit('close', 1, null);
  });
  return {
    ready, child,
    stop: () => { void launch.then(server => server.shutdown({}, { gracefulTimeoutMs: 7000 }), () => undefined); },
  };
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
