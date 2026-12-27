import { AsyncLocalStorage } from 'node:async_hooks';
import { join } from 'node:path';
import { createAgentRuntimeBindings, createNativeAgentRuntime } from '@jini-ai/agent-runtime';
import { createAgentExecutor, createInMemoryEventLog, createRunLifecycle } from '@jini-ai/daemon';
import { createAtomicWriterPort, createFileLockPort } from '@jini-ai/node-adapters/fs';
import { createProcessControlPort, nodeCommandShell } from '@jini-ai/node-adapters/process';
import { backupOriginalOnce, withFileLock, writeFileAtomicAsync, writeJsonFileAtomicAsync } from '@jini-ai/platform/fs';
import { listProcessSnapshots, stopProcesses, waitForProcessExit } from '@jini-ai/platform/process';
import { externalDriverTools, type ExternalDriverEnvironment } from './external-driver.js';
import { spawnAgentProcess } from './process.js';

/** A Studio turn the executor is serving. Turns of different conversations run at the same time. */
type NativeRunContext = { runId: string; endpoint: string; token: string; signal: AbortSignal; spawned(): void };
export type NativeExecutor = {
  lifecycle: ReturnType<typeof createRunLifecycle>;
  native: ReturnType<typeof createNativeAgentRuntime>;
  agentRuntime: ReturnType<typeof createAgentRuntimeBindings>;
  executor: ReturnType<typeof createAgentExecutor>;
  /** Serve `run` until the returned release is called. */
  bind(run: NativeRunContext): () => void;
  close(): Promise<void>;
};
export type NativeExecutors = ReturnType<typeof createNativeExecutors>;

/**
 * One Jini executor, lifecycle and runtime for the worker's lifetime. Jini's live chats keep each conversation's CLI
 * process between turns and put it to sleep when idle; an executor made per turn would end that process after every
 * reply. A changed MCP origin or login environment replaces the executor, closing its live chats once the turns it
 * is still serving have ended.
 */
export function createNativeExecutors({ state, driver }: { state: string; driver?: ExternalDriverEnvironment }) {
  const open = new Map<string, ReturnType<typeof openNativeExecutor>>();
  let current: string | undefined;
  /** Close every replaced executor that serves nothing. */
  async function sweep() {
    const idle = [...open].filter(([key, entry]) => key !== current && !entry.serving());
    for (const [key] of idle) open.delete(key);
    await Promise.all(idle.map(([, entry]) => entry.executor.close()));
  }
  return {
    async get({ env, endpoint }: { env: NodeJS.ProcessEnv; endpoint: string }): Promise<NativeExecutor> {
      const daemonUrl = new URL(endpoint).origin;
      current = daemonUrl + '\n' + JSON.stringify(env);
      const entry = open.get(current) ?? openNativeExecutor({ env, state, daemonUrl, driver, released: () => { void sweep().catch(() => undefined); } });
      open.set(current, entry);
      await sweep();
      return entry.executor;
    },
    async close() {
      const all = [...open.values()];
      open.clear();
      await Promise.all(all.map(entry => entry.executor.close()));
    },
  };
}

function openNativeExecutor({ env, state, daemonUrl, driver, released }: {
  env: NodeJS.ProcessEnv; state: string; daemonUrl: string; driver?: ExternalDriverEnvironment; released(): void;
}): { executor: NativeExecutor; serving(): boolean } {
  const turns = new Map<string, NativeRunContext>();
  /** Which turn's work is running, so a spawned CLI is counted for that turn. */
  const dispatching = new AsyncLocalStorage<NativeRunContext>();
  const bound = (runId: string) => {
    const turn = turns.get(runId);
    if (!turn) throw new Error('No Studio turn is waiting for this MCP endpoint.');
    return turn;
  };
  const lifecycle = createRunLifecycle({ eventLog: createInMemoryEventLog({}, { maxEntriesPerRun: 4096 }) }, { slowRunThresholdMs: null });
  // Only the runtime sees the driver's variables. CLIs launch from `env`, without them.
  const native = driver ? createNativeAgentRuntime({ env: { ...env, ...driver } }, { allowExternalDriver: true, isPackaged: false })
    : createNativeAgentRuntime({ env });
  const agentRuntime = createAgentRuntimeBindings({ runtime: native }, { codexSessionStoreDir: join(state, 'codex-state') });
  const executor = createAgentExecutor({ lifecycle, hostEnv: env, agentRuntime, runtime: {
    spawn(args, options) {
      const run = dispatching.getStore();
      run?.signal.throwIfAborted();
      const child = spawnAgentProcess(args, options);
      if (run) child.once('spawn', run.spawned);
      return child;
    },
    processes: createProcessControlPort({ functions: { listProcessSnapshots, stopProcesses, waitForProcessExit } }),
    fileLock: createFileLockPort({ withFileLock }),
    writer: createAtomicWriterPort({ backupOriginalOnce, writeFileAtomicAsync, writeJsonFileAtomicAsync }),
    commandShell: nodeCommandShell({ env }),
  } }, { processSupervisor: { supervisorPath: process.env.SANAA_AGENT_SUPERVISOR }, mcpJsonInjection: {
    command: process.execPath, daemonUrl, httpPolicy: 'required', toolApprovalOwner: 'host', probeOnFailure: false,
    // Each turn has its own MCP token; Jini rebinds a live process to the turn's endpoint.
    prepareHttp: async ({ runId }) => {
      const run = bound(runId);
      return { url: run.endpoint, token: run.token, close: async () => undefined };
    },
    // The external driver has no MCP client: it calls Studio's tool routes with the turn's token.
    ...(driver ? { credential: ({ runId }) => bound(runId).token, startupToolIds: () => externalDriverTools } : {}),
  } });
  const served: NativeExecutor = {
    lifecycle, native, agentRuntime, executor,
    bind(run) {
      turns.set(run.runId, run);
      // Everything the caller does for this turn from here on inherits it, the CLI's spawn included.
      dispatching.enterWith(run);
      return () => { if (turns.delete(run.runId)) released(); };
    },
    async close() {
      try { await executor.closeLiveChats?.({ shutdown: true }); }
      finally { await native.dispose({}); }
    },
  };
  return { executor: served, serving: () => turns.size > 0 };
}
