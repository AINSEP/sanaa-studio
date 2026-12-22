import { join } from 'node:path';
import { createAgentRuntimeBindings, createNativeAgentRuntime } from '@jini-ai/agent-runtime';
import { createAgentExecutor, createInMemoryEventLog, createRunLifecycle } from '@jini-ai/daemon';
import { createAtomicWriterPort, createFileLockPort } from '@jini-ai/node-adapters/fs';
import { createProcessControlPort, nodeCommandShell } from '@jini-ai/node-adapters/process';
import { backupOriginalOnce, withFileLock, writeFileAtomicAsync, writeJsonFileAtomicAsync } from '@jini-ai/platform/fs';
import { listProcessSnapshots, stopProcesses, waitForProcessExit } from '@jini-ai/platform/process';
import { spawnAgentProcess } from './process.js';

/** The Studio turn the executor is serving. The worker runs one turn at a time. */
export type NativeRunContext = { runId: string; endpoint: string; token: string; signal: AbortSignal; spawned(): void };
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
 * reply. A changed MCP origin or login environment replaces the executor, closing its live chats first.
 */
export function createNativeExecutors({ state }: { state: string }) {
  let open: { key: string; executor: NativeExecutor } | undefined;
  async function close() {
    const previous = open;
    open = undefined;
    await previous?.executor.close();
  }
  return {
    async get({ env, endpoint }: { env: NodeJS.ProcessEnv; endpoint: string }): Promise<NativeExecutor> {
      const daemonUrl = new URL(endpoint).origin;
      const key = daemonUrl + '\n' + JSON.stringify(env);
      if (open?.key === key) return open.executor;
      await close();
      const executor = openNativeExecutor({ env, state, daemonUrl });
      open = { key, executor };
      return executor;
    },
    close,
  };
}

function openNativeExecutor({ env, state, daemonUrl }: { env: NodeJS.ProcessEnv; state: string; daemonUrl: string }): NativeExecutor {
  let current: NativeRunContext | undefined;
  const lifecycle = createRunLifecycle({ eventLog: createInMemoryEventLog({}, { maxEntriesPerRun: 4096 }) }, { slowRunThresholdMs: null });
  const native = createNativeAgentRuntime({ env });
  const agentRuntime = createAgentRuntimeBindings({ runtime: native }, { codexSessionStoreDir: join(state, 'codex-state') });
  const executor = createAgentExecutor({ lifecycle, hostEnv: env, agentRuntime, runtime: {
    spawn(args, options) {
      const run = current;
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
      const run = current;
      if (run?.runId !== runId) throw new Error('No Studio turn is waiting for this MCP endpoint.');
      return { url: run.endpoint, token: run.token, close: async () => undefined };
    },
  } });
  return {
    lifecycle, native, agentRuntime, executor,
    bind(run) {
      current = run;
      return () => { if (current === run) current = undefined; };
    },
    async close() {
      try { await executor.closeLiveChats?.({ shutdown: true }); }
      finally { await native.dispose({}); }
    },
  };
}
