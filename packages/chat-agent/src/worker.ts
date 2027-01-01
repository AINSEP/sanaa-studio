import { hasSavedKeys, selectedKeys, withSavedStatus, withoutProviderKeys } from './opencode-keys.js';
import { isAbsolute } from 'node:path';
import { CliFailure, Refusal, type ConfirmCliAction, type ProviderId, type WorkerTurn } from '@sanaa/contracts';
import { workerReply, workerRequest } from './worker-messages.js';
import { openTrace } from '@sanaa/trace-sqlite';
import { listAgents } from './agents.js';
import { z } from 'zod';
import { classifyFailure } from './failure.js';
import { runConsole } from './console.js';
import { baseEnvironment, createShellEnvironment } from './environment.js';
import { externalDriver, externalDriverEnvironment } from './external-driver.js';
import { createInventory } from './inventory.js';
import { runNative } from './native.js';
import { createWorkerApprovals } from './worker-approvals.js';
import { createNativeExecutors, type NativeExecutors } from './native-executor.js';
import { createWorkerTrace, type PendingTrace } from './worker-trace.js';

const config = z.object({
  SANAA_AGENT_STATE: z.string().refine(isAbsolute), SANAA_COMMAND_GUIDANCE: z.string().min(1),
  SANAA_TRACE_PATH: z.string().refine(isAbsolute, 'SANAA_TRACE_PATH must be absolute').optional(),
  SANAA_TRACE_SCENARIO: z.string().regex(/^[\w.-]{1,64}$/).default('default'),
  SANAA_TRACE_COMMIT: z.string().regex(/^[\w.-]{1,64}$/).default('unknown'),
  SANAA_TRACE_LOCAL: z.literal('1').optional(), SANAA_TRACE_APP_VERSION: z.string().optional(),
});

export function startWorker() {
  const { SANAA_AGENT_STATE: state, SANAA_COMMAND_GUIDANCE: commandGuidance,
    SANAA_TRACE_PATH: path, SANAA_TRACE_SCENARIO: scenario, SANAA_TRACE_COMMIT: commit, SANAA_TRACE_LOCAL: local, SANAA_TRACE_APP_VERSION: appVersion } = config.parse(process.env);
  const settings = path ? { path, scenario, commit, local: local === '1', appVersion, role: 'agent-worker' } : undefined;
  const trace = settings ? createWorkerTrace(async () => {
    const lease = await openTrace({ settings }, { onFailure: reportTraceFailure });
    if (!lease) throw new Error('The local trace is unavailable.');
    return lease;
  }, reportTraceFailure) : undefined;
  if (settings?.local) void trace?.get();
  // The server passes the driver's variables only when it offers the driver.
  const driver = externalDriverEnvironment(process.env);
  const base = baseEnvironment(process.env);
  const scan = createInventory(base, { driver });
  const inventory = Object.assign(async (request: Parameters<typeof scan>[0]) => {
    const result = await scan(request);
    if (request.turn) return result;
    return { ...result, providers: await withSavedStatus(state, result.providers) };
  }, { turnFailed: scan.turnFailed });
  const shell = createShellEnvironment(base);
  const agents = createAgentCatalog(inventory);
  // Created once so Jini's live chats keep each conversation's CLI running between turns.
  const executors = createNativeExecutors({ state, driver });
  /** Every turn still running. Conversations answer at the same time, so there is no limit on them. */
  const active = new Map<string, { abort: AbortController; done: Promise<void> }>();
  let stopping = false;
  const send = (raw: unknown) => { if (process.connected) process.send?.(workerReply.parse(raw)); };
  const approvals = createWorkerApprovals(send);
  process.on('message', raw => {
    if (stopping) return;
    const parsed = workerRequest.safeParse(raw);
    if (!parsed.success) return;
    const request = parsed.data;
    if (request.type === 'cancel') return void active.get(request.id)?.abort.abort();
    if (request.type === 'approval') return approvals.answer(request.ask, request.answer);
    if (request.type !== 'run') { void answerQuery(request, { inventory, agents, send }); return; }
    const { turn } = request;
    if (active.has(turn.id)) return;
    const abort = new AbortController();
    const done = run({ turn, signal: abort.signal, confirm: approvals.forTurn(turn.id, abort.signal), state, inventory, shell, executors, send, commandGuidance, trace: trace?.get() })
      .finally(() => { active.delete(turn.id); });
    active.set(turn.id, { abort, done });
  });
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const running = [...active.values()];
    for (const turn of running) turn.abort.abort();
    void Promise.allSettled(running.map(turn => turn.done)).finally(async () => {
      await executors.close().catch(() => undefined);
      await trace?.close();
      process.exit(0);
    });
  };
  process.once('disconnect', stop);
  process.once('SIGTERM', stop);
}

/** Model discovery runs each CLI, so one answer serves a minute unless the owner asks again. */
function createAgentCatalog(inventory: ReturnType<typeof createInventory>) {
  let last: { at: number; personal: boolean; rows: ReturnType<typeof listAgents> } | undefined;
  return ({ refresh, personal, first }: { refresh: boolean; personal: boolean; first?: ProviderId }) => {
    if (!refresh && last?.personal === personal && Date.now() - last.at < 60_000) return last.rows;
    const rows = inventory({ refresh, first }).then(scan => listAgents({ ...scan, personal }));
    last = { at: Date.now(), personal, rows };
    rows.catch(() => { last = undefined; });
    return rows;
  };
}

type Query = Exclude<z.output<typeof workerRequest>, { type: 'run' | 'cancel' | 'approval' }>;
async function answerQuery(request: Query, { inventory, agents, send }: {
  inventory: ReturnType<typeof createInventory>; agents: ReturnType<typeof createAgentCatalog>; send(raw: unknown): void;
}) {
  const { id } = request;
  try {
    if (request.type === 'agents') send({ type: 'agents', id, agents: await agents(request) });
    else send({ type: 'inventory', id, providers: (await inventory(request)).providers });
  } catch (error) { send({ type: 'failed', id, ...classifyFailure(error, { message: 'Studio could not check CLI sign-in.' }) }); }
}

function reportTraceFailure(error: unknown) {
  process.stderr.write(JSON.stringify({ event: 'trace-failure', name: error instanceof Error ? error.name : 'Error' }) + '\n');
}

async function run({ turn, signal, confirm, state, inventory, shell, executors, send, commandGuidance, trace }: {
  turn: WorkerTurn; signal: AbortSignal; confirm: ConfirmCliAction; state: string; inventory: ReturnType<typeof createInventory>; executors: NativeExecutors;
  shell: ReturnType<typeof createShellEnvironment>; send(raw: unknown): void;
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
      const loginShell = turn.fullAccess?.loginEnvironment === true;
      env = loginShell ? { ...withoutProviderKeys(await shell()), ...loginEnv } : loginEnv;
      signal.throwIfAborted();
      if (provider === 'gemini') throw new Refusal('unavailable', 'Gemini CLI no longer serves individual subscriptions.');
      const keys = await turnCredentials(state, turn, providers);
      const sink = trace ? (await trace)?.aiTrace : undefined;
      const result = await runNative({ turn: { ...turn, provider }, signal, confirm, state, env, loginShell, emit, commandGuidance, executors,
        keys, trace: sink, spawned: () => { started = provider !== externalDriver; send({ type: 'spawned', id }); } });
      return send({ type: 'done', id, session: result.session });
    }
    send({ type: 'done', id });
  } catch (error) {
    inventory.turnFailed({ started, cancelled: signal.aborted, error });
    send({ type: 'failed', id, ...classifyFailure(error, { env }) });
  }
}

type Status = Awaited<ReturnType<ReturnType<typeof createInventory>>>['providers'][number];

async function turnCredentials(state: string, turn: WorkerTurn, providers: Status[]) {
  const status = providers.find(entry => entry.id === turn.provider);
  const keys = await selectedKeys(state, turn);
  if (keys && status?.installed) return keys;
  if (turn.provider === 'opencode' && status?.installed && status.auth !== 'signed-in' && await hasSavedKeys(state)) {
    throw new Refusal('unavailable', 'Choose an OpenCode model for a saved provider or sign in to SubQ.');
  }
  requireSignedIn(status, turn.provider);
  return undefined;
}

function requireSignedIn(status: Status | undefined, provider: WorkerTurn['provider']) {
  if (!status?.installed) throw new CliFailure('This CLI is not installed. Install it, then recheck providers in Studio settings.',
    'Provider inventory could not find the ' + provider + ' CLI.');
  if (status.auth === 'signed-in') return;
  throw new Refusal('unavailable', provider === 'opencode'
    ? 'OpenCode is not signed in. Run `opencode auth login` and choose SubQ, then recheck providers in Studio settings.'
    : 'Sign in to the CLI and recheck providers in Studio settings.');
}
