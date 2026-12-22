import { isAbsolute } from 'node:path';
import { Refusal, workerReply, workerRequest, type WorkerTurn } from '@sanaa/contracts';
import { openTrace } from '@sanaa/trace-sqlite';
import { z } from 'zod';
import { classifyFailure } from './failure.js';
import { runConsole } from './console.js';
import { baseEnvironment } from './environment.js';
import { externalDriver, externalDriverEnvironment } from './external-driver.js';
import { createInventory } from './inventory.js';
import { runNative } from './native.js';
import { createNativeExecutors, type NativeExecutors } from './native-executor.js';
import { createWorkerTrace, type PendingTrace } from './worker-trace.js';

const config = z.object({
  SANAA_AGENT_STATE: z.string().refine(isAbsolute), SANAA_COMMAND_GUIDANCE: z.string().min(1),
  SANAA_TRACE_PATH: z.string().refine(isAbsolute, 'SANAA_TRACE_PATH must be absolute').optional(),
  SANAA_TRACE_SCENARIO: z.string().regex(/^[\w.-]{1,64}$/).default('default'),
  SANAA_TRACE_COMMIT: z.string().regex(/^[\w.-]{1,64}$/).default('unknown'),
  SANAA_TRACE_LOCAL: z.literal('1').optional(),
});

export function startWorker() {
  const { SANAA_AGENT_STATE: state, SANAA_COMMAND_GUIDANCE: commandGuidance,
    SANAA_TRACE_PATH: path, SANAA_TRACE_SCENARIO: scenario, SANAA_TRACE_COMMIT: commit, SANAA_TRACE_LOCAL: local } = config.parse(process.env);
  const settings = path ? { path, scenario, commit, local: local === '1' } : undefined;
  const trace = settings ? createWorkerTrace(async () => {
    const lease = await openTrace({ settings }, { onFailure: reportTraceFailure });
    if (!lease) throw new Error('The local trace is unavailable.');
    return lease;
  }, reportTraceFailure) : undefined;
  // The server passes the driver's variables only when it offers the driver.
  const driver = externalDriverEnvironment(process.env);
  const inventory = createInventory(baseEnvironment(process.env), { driver });
  // Created once so Jini's live chats keep each conversation's CLI running between turns.
  const executors = createNativeExecutors({ state, driver });
  let active: { id: string; abort: AbortController; done: Promise<void> } | undefined;
  let stopping = false;
  const send = (raw: unknown) => { if (process.connected) process.send?.(workerReply.parse(raw)); };
  process.on('message', raw => {
    if (stopping) return;
    const parsed = workerRequest.safeParse(raw);
    if (!parsed.success) return;
    const request = parsed.data;
    if (request.type === 'cancel') {
      if (active?.id === request.id) active.abort.abort();
      return;
    }
    if (request.type === 'inventory') {
      void inventory(request).then(value => send({ type: 'inventory', id: request.id, providers: value.providers }),
        error => send({ type: 'failed', id: request.id, ...classifyFailure(error, { message: 'Studio could not check CLI sign-in.' }) }));
      return;
    }
    const { turn } = request;
    if (active) { send({ type: 'failed', id: turn.id, code: 'busy', message: 'The assistant is already working on a reply.' }); return; }
    const abort = new AbortController();
    const done = run({ turn, signal: abort.signal, state, inventory, executors, send, commandGuidance, trace: trace?.get() })
      .finally(() => { active = undefined; });
    active = { id: turn.id, abort, done };
  });
  const stop = () => {
    if (stopping) return;
    stopping = true;
    active?.abort.abort();
    void Promise.resolve(active?.done).finally(async () => {
      await executors.close().catch(() => undefined);
      await trace?.close();
      process.exit(0);
    });
  };
  process.once('disconnect', stop);
  process.once('SIGTERM', stop);
}

function reportTraceFailure(error: unknown) {
  process.stderr.write(JSON.stringify({ event: 'trace-failure', name: error instanceof Error ? error.name : 'Error' }) + '\n');
}

async function run({ turn, signal, state, inventory, executors, send, commandGuidance, trace }: {
  turn: WorkerTurn; signal: AbortSignal; state: string; inventory: ReturnType<typeof createInventory>; executors: NativeExecutors;
  send(raw: unknown): void;
  commandGuidance: string; trace?: PendingTrace;
}) {
  const { id, provider } = turn;
  const emit: Parameters<typeof runNative>[0]['emit'] = event => send({ type: 'event', id, event });
  let env: NodeJS.ProcessEnv | undefined;
  let started = false;
  try {
    if (provider === 'local') emit({ kind: 'text', text: await runConsole(turn, signal) });
    else {
      const { env: loginEnv, providers } = await inventory({ refresh: false, turn: provider });
      env = loginEnv;
      signal.throwIfAborted();
      if (provider === 'gemini') throw new Refusal('unavailable', 'Gemini CLI no longer serves individual subscriptions.');
      requireSignedIn(providers.find(entry => entry.id === provider), provider);
      const sink = trace ? (await trace)?.aiTrace : undefined;
      const result = await runNative({ turn: { ...turn, provider }, signal, state, env, emit, commandGuidance, executors,
        trace: sink, spawned: () => { started = provider !== externalDriver; send({ type: 'spawned', id }); } });
      return send({ type: 'done', id, session: result.session });
    }
    send({ type: 'done', id });
  } catch (error) {
    inventory.turnFailed({ started, cancelled: signal.aborted, error });
    send({ type: 'failed', id, ...classifyFailure(error, { env }) });
  }
}

function requireSignedIn(status: Awaited<ReturnType<ReturnType<typeof createInventory>>>['providers'][number] | undefined, provider: WorkerTurn['provider']) {
  if (!status?.installed) throw new Refusal('unavailable', 'This CLI is not installed. Install it, then recheck providers in Studio settings.');
  if (status.auth === 'signed-in') return;
  throw new Refusal('unavailable', provider === 'opencode'
    ? 'OpenCode is not signed in. Run `opencode auth login` and choose SubQ, then recheck providers in Studio settings.'
    : 'Sign in to the CLI and recheck providers in Studio settings.');
}
