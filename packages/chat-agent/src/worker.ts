import { isAbsolute } from 'node:path';
import { Refusal, workerRequest, workerReply, type WorkerTurn } from '@sanaa/contracts';
import { openSqliteTrace } from '@sanaa/trace-sqlite';
import { z } from 'zod';
import { runConsole } from './console.js';
import { baseEnvironment } from './environment.js';
import { createInventory } from './inventory.js';
import { runNative } from './native.js';
import { incidentDetail } from './redaction.js';

const config = z.object({
  SANAA_AGENT_STATE: z.string().refine(isAbsolute), SANAA_COMMAND_GUIDANCE: z.string().min(1),
  SANAA_TRACE_PATH: z.string().refine(isAbsolute, 'SANAA_TRACE_PATH must be absolute').optional(),
  SANAA_TRACE_SCENARIO: z.string().regex(/^[\w.-]{1,64}$/).default('default'),
  SANAA_TRACE_COMMIT: z.string().regex(/^[\w.-]{1,64}$/).default('unknown'),
});
type PendingTrace = Promise<Awaited<ReturnType<typeof openSqliteTrace>> | undefined>;

export function startWorker() {
  const { SANAA_AGENT_STATE: state, SANAA_COMMAND_GUIDANCE: commandGuidance,
    SANAA_TRACE_PATH: path, SANAA_TRACE_SCENARIO: scenario, SANAA_TRACE_COMMIT: commit } = config.parse(process.env);
  const trace = path ? memo(() => openSqliteTrace({ settings: { path, scenario, commit } }, { onFailure: reportTraceFailure })
    .catch(reportTraceFailure)) : undefined;
  const inventory = createInventory(baseEnvironment(process.env));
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
    const done = run({ turn, signal: abort.signal, state, inventory, send, commandGuidance, trace: trace?.get() })
      .finally(() => { active = undefined; });
    active = { id: turn.id, abort, done };
  });
  const stop = () => {
    if (stopping) return;
    stopping = true;
    active?.abort.abort();
    void Promise.resolve(active?.done).finally(async () => {
      await closeTrace(trace?.peek());
      process.exit(0);
    });
  };
  process.once('disconnect', stop);
  process.once('SIGTERM', stop);
}

function memo(open: () => PendingTrace) {
  let pending: PendingTrace | undefined;
  return { get: () => pending ??= open(), peek: () => pending };
}

function reportTraceFailure(error: unknown) {
  process.stderr.write(JSON.stringify({ event: 'trace-failure', name: error instanceof Error ? error.name : 'Error' }) + '\n');
  return undefined;
}

async function closeTrace(trace: PendingTrace | undefined) {
  try { await (await trace)?.close(); }
  catch (error) { reportTraceFailure(error); }
}

async function run({ turn, signal, state, inventory, send, commandGuidance, trace }: {
  turn: WorkerTurn; signal: AbortSignal; state: string; inventory: ReturnType<typeof createInventory>; send(raw: unknown): void;
  commandGuidance: string; trace?: PendingTrace;
}) {
  const { id, provider } = turn;
  const emit: Parameters<typeof runNative>[0]['emit'] = event => send({ type: 'event', id, event });
  let env: NodeJS.ProcessEnv | undefined;
  try {
    if (provider === 'local') emit({ kind: 'text', text: await runConsole(turn, signal) });
    else {
      const { env: loginEnv, providers } = await inventory({ refresh: false });
      env = loginEnv;
      signal.throwIfAborted();
      if (provider === 'gemini') throw new Refusal('unavailable', 'Gemini CLI no longer serves individual subscriptions.');
      requireSignedIn(providers.find(entry => entry.id === provider), provider);
      const sink = trace ? (await trace)?.aiTrace : undefined;
      const result = await runNative({ turn: { ...turn, provider }, signal, state, env, emit, commandGuidance,
        trace: sink, spawned: () => send({ type: 'spawned', id }) });
      return send({ type: 'done', id, session: result.session });
    }
    send({ type: 'done', id });
  } catch (error) {
    send({ type: 'failed', id, ...classifyFailure(error, { env }) });
  }
}

function classifyFailure(error: unknown, { env, message = 'The local assistant did not complete the request.' }: {
  env?: NodeJS.ProcessEnv; message?: string;
}) {
  if (error instanceof Refusal) return { code: error.code, message: error.message };
  if (error instanceof z.ZodError || error instanceof SyntaxError) {
    return { code: 'invalid_input', message: 'Check the command format. Use /describe TOOL or /invoke followed by a JSON object with id and input.' };
  }
  return { code: 'incident', message, detail: incidentDetail(error, env) };
}

function requireSignedIn(status: Awaited<ReturnType<ReturnType<typeof createInventory>>>['providers'][number] | undefined, provider: WorkerTurn['provider']) {
  if (!status?.installed) throw new Refusal('unavailable', 'This CLI is not installed. Install it, then recheck providers in Studio settings.');
  if (status.auth === 'signed-in') return;
  throw new Refusal('unavailable', provider === 'opencode'
    ? 'OpenCode is not signed in. Run `opencode auth login` and choose SubQ, then recheck providers in Studio settings.'
    : 'Sign in to the CLI and recheck providers in Studio settings.');
}
