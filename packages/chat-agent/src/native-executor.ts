import { AsyncLocalStorage } from 'node:async_hooks';
import { join } from 'node:path';
import { createAgentRuntimeBindings, createNativeAgentRuntime } from '@jini-ai/agent-runtime';
import { createAgentExecutor, createInMemoryEventLog, createRunLifecycle } from '@jini-ai/daemon';
import { createAtomicWriterPort, createFileLockPort } from '@jini-ai/node-adapters/fs';
import { createProcessControlPort, nodeCommandShell } from '@jini-ai/node-adapters/process';
import { backupOriginalOnce, withFileLock, writeFileAtomicAsync, writeJsonFileAtomicAsync } from '@jini-ai/platform/fs';
import { listProcessSnapshots, stopProcesses, waitForProcessExit } from '@jini-ai/platform/process';
import type { ConfirmCliAction } from '@sanaa/contracts';
import { cliApprovals } from './approval-cards.js';
import { externalDriverTools, type ExternalDriverEnvironment } from './external-driver.js';
import { spawnAgentProcess } from './process.js';
import { credentialEnvironmentValues } from './redaction.js';

const nobodyToAsk: ConfirmCliAction = async () => ({ confirmed: false, reason: 'abandoned' });

/** A Studio turn the executor is serving. Turns of different conversations run at the same time. */
type NativeRunContext = { runId: string; endpoint: string; token: string; secrets?: string[]; signal: AbortSignal; spawned(): void; confirm?: ConfirmCliAction };
export type NativeExecutor = {
  lifecycle: ReturnType<typeof createRunLifecycle>;
  native: ReturnType<typeof createNativeAgentRuntime>;
  agentRuntime: ReturnType<typeof createAgentRuntimeBindings>;
  executor: ReturnType<typeof createAgentExecutor>;
  /** Jini approval ports for the actions a run can execute. */
  approvals: ReturnType<typeof cliApprovals>;
};
/**
 * One turn's hold on an executor, taken by `get` so that no other turn's `get` can close it in between. `release` ends
 * the hold, however far the turn got, and counts once.
 */
export type NativeLease = NativeExecutor & {
  /** Serve `run` while `work` runs. Only `work` and what it starts see the turn, the CLI's spawn included. */
  bind<T>(run: NativeRunContext, work: () => Promise<T>): Promise<T>;
  release(): void;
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
  const retiring = new Set<Promise<void>>();
  let current: string | undefined;

  // An executor leaves the lookup before cleanup completes, so shutdown also needs to see pending retirements.
  function retire(entry: ReturnType<typeof openNativeExecutor>) {
    const closing = entry.close().finally(() => { retiring.delete(closing); });
    retiring.add(closing);
    return closing;
  }

  /** Close every replaced executor that serves nothing. */
  async function sweep() {
    const idle = [...open].filter(([key, entry]) => key !== current && !entry.serving());
    for (const [key] of idle) open.delete(key);
    await Promise.all(idle.map(([, entry]) => retire(entry)));
  }
  return {
    async get({ env, endpoint, fingerprint }: { env: NodeJS.ProcessEnv; endpoint: string; fingerprint?: string }): Promise<NativeLease> {
      const daemonUrl = new URL(endpoint).origin;
      current = daemonUrl + '\n' + JSON.stringify([env, fingerprint]);
      const entry = open.get(current) ?? openNativeExecutor({ env, state, daemonUrl, driver, released: () => { void sweep().catch(() => undefined); } });
      open.set(current, entry);
      // Taken before the first await: from here on the executor counts as in use.
      const lease = entry.lease();
      try { await sweep(); }
      catch (error) { lease.release(); throw error; }
      return lease;
    },
    async close() {
      const all = [...open.values()];
      open.clear();
      all.forEach(retire);
      const results = await Promise.allSettled(retiring);
      const failed = results.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
    },
  };
}

function openNativeExecutor({ env, state, daemonUrl, driver, released }: {
  env: NodeJS.ProcessEnv; state: string; daemonUrl: string; driver?: ExternalDriverEnvironment; released(): void;
}): { lease(): NativeLease; serving(): boolean; close(): Promise<void> } {
  const turns = new Map<string, NativeRunContext>();
  /** Which turn's work is running, so a spawned CLI is counted for that turn. */
  const dispatching = new AsyncLocalStorage<NativeRunContext>();
  const bound = (runId: string) => {
    const turn = turns.get(runId);
    if (!turn) throw new Error('No Studio turn is waiting for this run.');
    return turn;
  };
  const lifecycle = createRunLifecycle({ eventLog: createInMemoryEventLog({}, { maxEntriesPerRun: 4096 }) }, {
    slowRunThresholdMs: null,
    readExactSecrets: ({ runId }) => [turns.get(runId)?.token, ...(turns.get(runId)?.secrets ?? []), ...credentialEnvironmentValues(process.env, env)],
  });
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
  const approvals = cliApprovals(runId => bound(runId).confirm ?? nobodyToAsk);
  const served: NativeExecutor = { lifecycle, native, agentRuntime, executor, approvals };
  async function close() {
    try { await executor.closeLiveChats?.({ shutdown: true }); }
    finally { await native.dispose({}); }
  }
  return { ...holds({ served, turns, dispatching, released }), close };
}

/** Counts the turns that hold an executor, from each `get` to that turn's one release. */
function holds({ served, turns, dispatching, released }: {
  served: NativeExecutor; turns: Map<string, NativeRunContext>; dispatching: AsyncLocalStorage<NativeRunContext>; released(): void;
}) {
  let held = 0;
  function lease(): NativeLease {
    held += 1;
    let runId: string | undefined;
    let ended = false;
    return { ...served,
      bind(run, work) {
        runId = run.runId;
        turns.set(run.runId, run);
        return dispatching.run(run, work);
      },
      release() {
        if (ended) return;
        ended = true;
        held -= 1;
        if (runId) turns.delete(runId);
        released();
      },
    };
  }
  return { lease, serving: () => held > 0 };
}
