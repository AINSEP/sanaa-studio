import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { AgentRunTrackingOutcome, ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { chatRunMs, CliFailure, Refusal, SessionLost, type ChatEvent, type CliApprovalAnswer, type ConfirmCliAction, type ChatAgent, type ProviderId, type ProviderStatus, type WorkerTurn } from '@sanaa/contracts';
import { workerReply, workerRequest } from './worker-messages.js';
import type { TraceSettings } from '@sanaa/trace-sqlite';
import { spawnAgentProcess } from './process.js';
import { baseEnvironment } from './environment.js';
import { externalDriverEnvironment } from './external-driver.js';
import { accessMode, sessionScope, threadDirectory } from './profile.js';
import type { z } from 'zod';

export { accessMode, conversationDirectory, outputFolder, sessionScope, threadDirectory } from './profile.js';
export { externalDriverTools } from './external-driver.js';

type Pull = z.output<typeof workerRequest>;
type Reply = z.output<typeof workerReply>;
type ReplyOf<T> = Extract<Reply, { type: T }>;
type AgentRun = {
  turn: Omit<WorkerTurn, 'endpoint'>; signal: AbortSignal; emit(event: ChatEvent): void; spawned?(): void;
  /** Shows the owner a card when the CLI asks to delete. Without it every such question goes unanswered. */
  confirm?: ConfirmCliAction;
};
type ClientOptions = {
  entry: string; execPath: string; electron: boolean; cwd: string; state: string; endpoint(): string; path?: string; commandGuidance: string;
  nodeArgs?: readonly string[]; trace?: TraceSettings; observability?: ObservabilityPort;
};

/** The scope under which this provider's CLI session in `workspace` may be resumed, with the owner's picks. */
const resumeScope = (provider: ProviderId, workspace: string, { model, folder }: { model?: string; folder?: string } = {}) =>
  sessionScope(provider, ['default', accessMode, folder ?? join(workspace, 'agent-state', threadDirectory)], model);

export function createAgentClient(required: ClientOptions) {
  const { ask, stop, workerPid } = createWorkerLink(required);
  return {
    stop, workerPid,
    sessionScope: resumeScope,
    ...questions(ask),
    async run({ turn, signal, emit, spawned, confirm }: AgentRun) {
      const askTurn = (trace?: WorkerTurn['trace']) => {
        signal.throwIfAborted();
        const payload = { type: 'run' as const, turn: { ...turn, endpoint: required.endpoint(), ...(trace === undefined ? {} : { trace }) } };
        return ask({ type: 'done', id: turn.id, payload, signal, emit, spawned, confirm }).then(({ session }) => ({ session }));
      };
      const { observability } = required;
      return observability ? trackedRun({ turn, signal, observability, ask: askTurn }) : askTurn();
    },
  };
}

/** The one worker process and the requests it is serving. */
function createWorkerLink(required: ClientOptions) {
  let child: ChildProcess | undefined;
  /** A worker that left a request unanswered while it was still serving others; it goes once they are done. */
  let stale: ChildProcess | undefined;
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
  /** Give up on a worker that stopped answering, so the next request gets a new one. */
  const retire = (worker: ChildProcess) => {
    if (child !== worker) return;
    // The other conversations' replies run in the same worker, and they were not the ones stopped.
    if (inflight > 1) stale = worker;
    else void stop();
  };
  /** Nothing is being served: a stale worker goes now, a healthy one after a quiet quarter of an hour. */
  const rest = () => {
    if (stale === child) return void stop();
    park = setTimeout(() => void stop(), 15 * 60_000);
    park.unref();
  };
  async function ask<T extends Asked>(args: Omit<Request<T>, 'child' | 'retire'>) {
    clearTimeout(park);
    inflight++;
    try {
      // Two workers must not share the state folder, so a leaving one finishes first.
      await leaving;
      return await request({ ...args, child: start(), retire });
    }
    finally {
      if (--inflight === 0 && child?.connected) rest();
    }
  }
  return { ask, stop, workerPid: () => child?.connected ? child.pid : undefined };
}

type Ask = <T extends Asked>(args: Omit<Request<T>, 'child' | 'retire'>) => Promise<ReplyOf<T>>;
/** What the worker reports about the installed CLIs. */
function questions(ask: Ask) {
  return {
    async inventory({ refresh, first, early }: { refresh: boolean; first?: ProviderId; early?: boolean }): Promise<ProviderStatus[]> {
      const id = randomUUID();
      return (await ask({ type: 'inventory', id, payload: { type: 'inventory', id, refresh, first, early } })).providers;
    },
    async agents({ refresh, personal = false, first }: { refresh: boolean; personal?: boolean; first?: ProviderId }): Promise<ChatAgent[]> {
      const id = randomUUID();
      return (await ask({ type: 'agents', id, payload: { type: 'agents', id, refresh, personal, first } })).agents;
    },
  };
}

function spawnWorker({ execPath, entry, cwd, path, state, commandGuidance, electron, trace, nodeArgs = [] }: ClientOptions) {
  const worker = spawnAgentProcess({ command: execPath, args: ['--optimize-for-size', ...nodeArgs, entry] }, {
    stdio: ['ignore', 'ignore', trace ? 'inherit' : 'ignore', 'ipc'], cwd, windowsHide: true,
    env: { ...baseEnvironment(process.env), ...externalDriverEnvironment(process.env, { electron }), ...(path === undefined ? {} : { PATH: path }), SANAA_AGENT_STATE: state,
      ...traceEnvironment(trace),
      SANAA_COMMAND_GUIDANCE: commandGuidance, ELECTRON_RUN_AS_NODE: electron ? '1' : undefined,
      SANAA_AGENT_SUPERVISOR: createRequire(import.meta.url).resolve('@jini-ai/platform/process/supervisor') },
  });
  // Each running reply listens on the worker; there is no limit on how many.
  worker.setMaxListeners(0);
  return worker;
}

function traceEnvironment(trace?: TraceSettings) {
  if (!trace) return {};
  return {
    SANAA_TRACE_PATH: trace.path, SANAA_TRACE_SCENARIO: trace.scenario, SANAA_TRACE_COMMIT: trace.commit,
    SANAA_TRACE_LOCAL: trace.local ? '1' : undefined, SANAA_TRACE_APP_VERSION: trace.appVersion,
  };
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
const replyMs = { inventory: 20_000, agents: 45_000, done: chatRunMs + 20_000 } as const;
type Request<T> = {
  type: T; id: string; child: ChildProcess; payload: Pull; signal?: AbortSignal;
  emit?(event: ChatEvent): void; spawned?(): void; confirm?: ConfirmCliAction; retire(worker: ChildProcess): void;
};
/** How long a cancelled turn may take to answer before its worker counts as wedged. */
const cancelGraceMs = 1500;
function request<T extends Asked>(input: Request<T>) {
  const { child, signal, id, type } = input;
  const parsed = workerRequest.safeParse(input.payload);
  if (!parsed.success) return Promise.reject(parsed.error);
  const payload = parsed.data;
  return new Promise<ReplyOf<T>>((resolve, reject) => {
    let grace: NodeJS.Timeout | undefined;
    const cards = ownerCards({ child, id, signal, confirm: input.confirm });
    const cleanup = () => {
      cards.close();
      clearTimeout(timer); clearTimeout(grace); signal?.removeEventListener('abort', cancel);
      child.off('message', receive); child.off('exit', lost); child.off('error', lost); child.off('disconnect', lost);
    };
    const lost = () => { cleanup(); reject(new Refusal('unavailable', 'The local assistant stopped. Try again.')); };
    const abandon = () => { cleanup(); input.retire(child); reject(signal?.reason as unknown); };
    const cancel = () => {
      grace ??= setTimeout(abandon, cancelGraceMs);
      if (child.connected) child.send({ type: 'cancel', id }, error => { if (error) lost(); });
    };
    const receive = (raw: unknown) => {
      const result = workerReply.safeParse(raw);
      if (!result.success || result.data.id !== id) return;
      const reply = result.data;
      if (reply.type === 'event') { input.emit?.(reply.event); return; }
      if (reply.type === 'spawned') { input.spawned?.(); return; }
      if (reply.type === 'approval') { cards.ask(reply); return; }
      if (reply.type === 'approval_withdrawn') { cards.withdraw(reply.ask); return; }
      cleanup();
      const failure = workerFailure({ reply, type, signal });
      if (failure) reject(failure.error);
      else resolve(reply as ReplyOf<T>);
    };
    const timer = setTimeout(() => {
      if (type === 'done' && child.connected) { cancel(); input.retire(child); }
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

/** The cards one request has open. Each ends when answered, when the worker withdraws it, or with the request. */
function ownerCards({ child, id, signal, confirm }: { child: ChildProcess; id: string; signal?: AbortSignal; confirm?: ConfirmCliAction }) {
  const open = new Map<string, AbortController>();
  const answer = (ask: string, value: CliApprovalAnswer) => {
    open.delete(ask);
    if (child.connected) child.send({ type: 'approval', id, ask, answer: value }, () => undefined);
  };
  const unanswered = { confirmed: false, reason: 'abandoned' } as const;
  return {
    ask({ ask, request }: ReplyOf<'approval'>) {
      if (!confirm) return answer(ask, unanswered);
      const card = new AbortController();
      open.set(ask, card);
      const ends = signal ? AbortSignal.any([signal, card.signal]) : card.signal;
      void confirm(request, ends).then(value => answer(ask, value), () => answer(ask, unanswered));
    },
    withdraw(ask: string) { open.get(ask)?.abort(); },
    close() { for (const card of open.values()) card.abort(); },
  };
}

function workerFailure({ reply, type, signal }: { reply: Reply; type: string; signal?: AbortSignal }) {
  if (signal?.aborted) return { error: signal.reason as unknown };
  if (reply.type === 'failed') return { error: replyError(reply) };
  if (reply.type !== type) return { error: new Refusal('unavailable', 'The assistant returned an unexpected reply.') };
}

function replyError(reply: ReplyOf<'failed'>) {
  if (reply.sessionLost) return new SessionLost(reply.message);
  if (reply.code === 'incident') return new Error(reply.detail ?? reply.message);
  // Only a failed CLI run sends a detail with a refusal.
  return reply.detail ? new CliFailure(reply.message, reply.detail) : new Refusal(reply.code ?? 'unavailable', reply.message);
}

/** The wait stays under the desktop app's 7 second limit for a server shutdown. A wedged worker ignores SIGTERM. */
function disconnect(child: ChildProcess) {
  return new Promise<void>(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
    // Resolve only on exit: until then the worker may still write its state and trace.
    const deadline = setTimeout(() => { if (!child.kill('SIGKILL')) resolve(); }, 5000);
    deadline.unref();
    child.once('exit', () => { clearTimeout(deadline); resolve(); });
    if (child.connected) child.disconnect();
  });
}
export { studioVault } from './sql/studio-vault.js';
export { providerScope } from './opencode-keys.js';
