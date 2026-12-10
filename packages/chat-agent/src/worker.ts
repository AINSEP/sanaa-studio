import { isAbsolute } from 'node:path';
import { Refusal, workerRequest, workerReply, type WorkerTurn } from '@sanaa/contracts';
import { z } from 'zod';
import { runConsole } from './console.js';
import { baseEnvironment } from './environment.js';
import { createInventory } from './inventory.js';
import { runNative } from './native.js';

const config = z.object({ SANAA_AGENT_STATE: z.string().refine(isAbsolute), SANAA_COMMAND_GUIDANCE: z.string().min(1) });
export function startWorker() {
  const { SANAA_AGENT_STATE: state, SANAA_COMMAND_GUIDANCE: commandGuidance } = config.parse(process.env);
  const inventory = createInventory(baseEnvironment(process.env));
  let active: { id: string; abort: AbortController; done: Promise<void> } | undefined;
  const send = (raw: unknown) => { if (process.connected) process.send?.(workerReply.parse(raw)); };
  process.on('message', raw => {
    const parsed = workerRequest.safeParse(raw);
    if (!parsed.success) return;
    const request = parsed.data;
    if (request.type === 'cancel') {
      if (active?.id === request.id) active.abort.abort();
      return;
    }
    if (request.type === 'inventory') {
      void inventory(request).then(value => send({ type: 'inventory', id: request.id, providers: value.providers }),
        () => send({ type: 'failed', id: request.id, message: 'Studio could not check CLI sign-in.' }));
      return;
    }
    const { turn } = request;
    if (active) { send({ type: 'failed', id: turn.id, message: 'The assistant is already working on a reply.' }); return; }
    const abort = new AbortController();
    const done = run({ turn, signal: abort.signal, state, inventory, send, commandGuidance }).finally(() => { active = undefined; });
    active = { id: turn.id, abort, done };
  });
  const stop = () => {
    active?.abort.abort();
    void Promise.resolve(active?.done).finally(() => process.exit(0));
  };
  process.once('disconnect', stop);
  process.once('SIGTERM', stop);
}

async function run({ turn, signal, state, inventory, send, commandGuidance }: {
  turn: WorkerTurn; signal: AbortSignal; state: string; inventory: ReturnType<typeof createInventory>; send(raw: unknown): void; commandGuidance: string;
}) {
  const { id, provider } = turn;
  const emit: Parameters<typeof runNative>[0]['emit'] = event => send({ type: 'event', id, event });
  try {
    if (provider === 'local') emit({ kind: 'text', text: await runConsole(turn, signal) });
    else {
      const { env, providers } = await inventory({ refresh: false });
      signal.throwIfAborted();
      if (provider === 'gemini') throw new Refusal('unavailable', 'Gemini CLI no longer serves individual subscriptions.');
      requireSignedIn(providers.find(entry => entry.id === provider));
      const result = await runNative({ turn: { ...turn, provider }, signal, state, env, emit, commandGuidance, spawned: () => send({ type: 'spawned', id }) });
      return send({ type: 'done', id, session: result.session });
    }
    send({ type: 'done', id });
  } catch (error) {
    const message = error instanceof Refusal ? error.message : consoleError(error);
    send({ type: 'failed', id, message });
  }
}
function consoleError(error: unknown) {
  return error instanceof z.ZodError || error instanceof SyntaxError
    ? 'Check the command format. Use /describe TOOL or /invoke followed by a JSON object with id and input.'
    : 'The local assistant did not complete the request.';
}

function requireSignedIn(status: Awaited<ReturnType<ReturnType<typeof createInventory>>>['providers'][number] | undefined) {
  if (!status?.installed) throw new Refusal('unavailable', 'This CLI is not installed. Install it, then recheck providers in Studio settings.');
  if (status.auth !== 'signed-in') throw new Refusal('unavailable', 'Sign in with the CLI’s subscription account and recheck providers in Studio settings.');
}
