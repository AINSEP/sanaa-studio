import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { AgentRunTrackingOutcome, ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { Refusal, SessionLost, workerReply, workerRequest, type ChatEvent, type ChatAgent, type ProviderStatus, type WorkerTurn } from '@sanaa/contracts';
import type { TraceSettings } from '@sanaa/trace-sqlite';
import { spawnAgentProcess } from './process.js';
import { baseEnvironment } from './environment.js';
import type { z } from 'zod';

export { accessMode, models, threadDirectory } from './profile.js';

type Pull = z.output<typeof workerRequest>;
type Reply = z.output<typeof workerReply>;
type ReplyOf<T> = Extract<Reply, { type: T }>;
type AgentRun = { turn: Omit<WorkerTurn, 'endpoint'>; signal: AbortSignal; emit(event: ChatEvent): void; spawned?(): void };
type ClientOptions = {
  entry: string; execPath: string; electron: boolean; cwd: string; state: string; endpoint(): string; path?: string; commandGuidance: string;
  trace?: TraceSettings; observability?: ObservabilityPort;
};

export function createAgentClient(required: ClientOptions) {
  let child: ChildProcess | undefined;
  let park: NodeJS.Timeout | undefined;
  let inflight = 0;
  let leaving = Promise.resolve();
  /** Resolves once the worker has closed its live chats and exited, so its files are no longer in use. */
  const stop = () => {
    clearTimeout(park);
    const worker = child;
    child = undefined;
    if (worker) leaving = disconnect(worker);
    return leaving;
  };
  function start() {
    if (child?.connected) return child;
    const worker = spawnWorker(required);
    worker.on('error', () => { if (child === worker) child = undefined; });
    child = worker;
    return worker;
  }
  async function ask<T extends Asked>(args: Omit<Request<T>, 'child'>) {
    clearTimeout(park);
    inflight++;
    try { return await request({ ...args, child: start() }); }
    finally {
      if (--inflight === 0 && child?.connected) { park = setTimeout(() => void stop(), 15 * 60_000); park.unref(); }
    }
  }
  return {
    stop,
    async inventory({ refresh }: { refresh: boolean }): Promise<ProviderStatus[]> {
      const id = randomUUID();
      return (await ask({ type: 'inventory', id, payload: { type: 'inventory', id, refresh } })).providers;
    },
    async agents({ refresh, personal = false }: { refresh: boolean; personal?: boolean }): Promise<ChatAgent[]> {
      const id = randomUUID();
      return (await ask({ type: 'agents', id, payload: { type: 'agents', id, refresh, personal } })).agents;
    },
    async run({ turn, signal, emit, spawned }: AgentRun) {
      const askTurn = (trace?: WorkerTurn['trace']) => {
        signal.throwIfAborted();
        const payload = { type: 'run' as const, turn: { ...turn, endpoint: required.endpoint(), ...(trace === undefined ? {} : { trace }) } };
        return ask({ type: 'done', id: turn.id, payload, signal, emit, spawned }).then(({ session }) => ({ session }));
      };
      const { observability } = required;
      return observability ? trackedRun({ turn, signal, observability, ask: askTurn }) : askTurn();
    },
  };
}

function spawnWorker({ execPath, entry, cwd, path, state, commandGuidance, electron, trace }: ClientOptions) {
  return spawnAgentProcess({ command: execPath, args: ['--optimize-for-size', entry] }, {
    stdio: ['ignore', 'ignore', trace ? 'inherit' : 'ignore', 'ipc'], cwd, windowsHide: true,
    env: { ...baseEnvironment(process.env), ...(path === undefined ? {} : { PATH: path }), SANAA_AGENT_STATE: state,
      SANAA_TRACE_PATH: trace?.path, SANAA_TRACE_SCENARIO: trace?.scenario, SANAA_TRACE_COMMIT: trace?.commit,
      SANAA_TRACE_LOCAL: trace?.local ? '1' : undefined,
      SANAA_COMMAND_GUIDANCE: commandGuidance, ELECTRON_RUN_AS_NODE: electron ? '1' : undefined,
      SANAA_AGENT_SUPERVISOR: createRequire(import.meta.url).resolve('@jini-ai/platform/process/supervisor') },
  });
}

async function trackedRun({ turn, signal, observability, ask }: Pick<AgentRun, 'turn' | 'signal'> & {
  observability: ObservabilityPort; ask(trace?: WorkerTurn['trace']): Promise<{ session: string | undefined }>;
}) {
  const tracker = observability.trackAgentRun({ runId: turn.id }, { agentName: turn.provider });
  let outcome: AgentRunTrackingOutcome = { status: 'succeeded' };
  try {
    return await tracker.run(() => ask(observability.activeTraceIds?.()));
  } catch (error) {
    if (!signal.aborted) outcome = { status: 'failed', error };
    else outcome = signal.reason instanceof Refusal ? { status: 'failed', error: signal.reason } : { status: 'canceled' };
    throw error;
  } finally {
    tracker.end(outcome);
  }
}

type Asked = 'inventory' | 'agents' | 'done';
/** Model discovery runs every installed CLI, so it gets longer than a sign-in check. */
const replyMs = { inventory: 20_000, agents: 45_000, done: 320_000 } as const;
type Request<T> = { type: T; id: string; child: ChildProcess; payload: Pull; signal?: AbortSignal; emit?(event: ChatEvent): void; spawned?(): void };
function request<T extends Asked>(input: Request<T>) {
  const { child, signal, id, type } = input;
  const parsed = workerRequest.safeParse(input.payload);
  if (!parsed.success) return Promise.reject(parsed.error);
  const payload = parsed.data;
  return new Promise<ReplyOf<T>>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer); signal?.removeEventListener('abort', cancel);
      child.off('message', receive); child.off('exit', lost); child.off('error', lost); child.off('disconnect', lost);
    };
    const lost = () => { cleanup(); reject(new Refusal('unavailable', 'The local assistant stopped. Try again.')); };
    const cancel = () => { if (child.connected) child.send({ type: 'cancel', id }, error => { if (error) lost(); }); };
    const receive = (raw: unknown) => {
      const result = workerReply.safeParse(raw);
      if (!result.success || result.data.id !== id) return;
      const reply = result.data;
      if (reply.type === 'event') { input.emit?.(reply.event); return; }
      if (reply.type === 'spawned') { input.spawned?.(); return; }
      cleanup();
      const failure = workerFailure({ reply, type, signal });
      if (failure) reject(failure.error);
      else resolve(reply as ReplyOf<T>);
    };
    const timer = setTimeout(() => {
      if (type === 'done' && child.connected) { cancel(); void disconnect(child); }
      lost();
    }, replyMs[type]);
    child.on('message', receive);
    child.once('exit', lost); child.once('error', lost); child.once('disconnect', lost);
    signal?.addEventListener('abort', cancel, { once: true });
    try { child.send(payload, error => { if (error) lost(); }); }
    catch (error) { cleanup(); reject(error); return; }
    if (signal?.aborted) cancel();
  });
}

function workerFailure({ reply, type, signal }: { reply: Reply; type: string; signal?: AbortSignal }) {
  if (signal?.aborted) return { error: signal.reason as unknown };
  if (reply.type === 'failed' && reply.sessionLost) return { error: new SessionLost(reply.message) };
  if (reply.type === 'failed') return { error: reply.code === 'incident'
    ? new Error(reply.detail ?? reply.message)
    : new Refusal(reply.code ?? 'unavailable', reply.message) };
  if (reply.type !== type) return { error: new Refusal('unavailable', 'The assistant returned an unexpected reply.') };
}

/** The wait stays under the desktop app's 7 second limit for a server shutdown. */
function disconnect(child: ChildProcess) {
  return new Promise<void>(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
    const deadline = setTimeout(() => { child.kill('SIGTERM'); resolve(); }, 5000);
    deadline.unref();
    child.once('exit', () => { clearTimeout(deadline); resolve(); });
    if (child.connected) child.disconnect();
  });
}
