import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Refusal, workerReply, workerRequest, type ChatEvent, type ProviderStatus, type WorkerTurn } from '@sanaa/contracts';
import { baseEnvironment } from './environment.js';
import type { z } from 'zod';

export { accessMode, models, threadDirectory } from './profile.js';

type Pull = z.output<typeof workerRequest>;
type Reply = z.output<typeof workerReply>;
type ReplyOf<T> = Extract<Reply, { type: T }>;

export function createAgentClient(required: {
  entry: string; execPath: string; electron: boolean; cwd: string; state: string; endpoint(): string; path?: string; commandGuidance: string;
}) {
  let child: ChildProcess | undefined;
  let park: NodeJS.Timeout | undefined;
  let inflight = 0;
  const stop = () => {
    clearTimeout(park);
    const worker = child;
    child = undefined;
    if (worker?.connected) disconnect(worker);
  };
  function start() {
    if (child?.connected) return child;
    const worker = spawn(required.execPath, ['--optimize-for-size', required.entry], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'], cwd: required.cwd, windowsHide: true,
      env: { ...baseEnvironment(process.env), ...(required.path === undefined ? {} : { PATH: required.path }), SANAA_AGENT_STATE: required.state,
        SANAA_COMMAND_GUIDANCE: required.commandGuidance, ELECTRON_RUN_AS_NODE: required.electron ? '1' : undefined },
    });
    worker.on('error', () => { if (child === worker) child = undefined; });
    child = worker;
    return worker;
  }
  async function ask<T extends 'inventory' | 'done'>(args: Omit<Request<T>, 'child'>) {
    clearTimeout(park);
    inflight++;
    try { return await request({ ...args, child: start() }); }
    finally {
      if (--inflight === 0 && child?.connected) { park = setTimeout(stop, 15 * 60_000); park.unref(); }
    }
  }
  return {
    stop,
    async inventory({ refresh }: { refresh: boolean }): Promise<ProviderStatus[]> {
      const id = randomUUID();
      return (await ask({ type: 'inventory', id, payload: { type: 'inventory', id, refresh } })).providers;
    },
    async run({ turn, signal, emit, spawned }: { turn: Omit<WorkerTurn, 'endpoint'>; signal: AbortSignal; emit(event: ChatEvent): void; spawned?(): void }) {
      signal.throwIfAborted();
      const payload = { type: 'run' as const, turn: { ...turn, endpoint: required.endpoint() } };
      return ask({ type: 'done', id: turn.id, payload, signal, emit, spawned }).then(({ session }) => ({ session }));
    },
  };
}

type Request<T> = { type: T; id: string; child: ChildProcess; payload: Pull; signal?: AbortSignal; emit?(event: ChatEvent): void; spawned?(): void };
function request<T extends 'inventory' | 'done'>(input: Request<T>) {
  const { child, signal, id, type } = input;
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
      if (type === 'done' && child.connected) { cancel(); disconnect(child); }
      lost();
    }, type === 'done' ? 320_000 : 20_000);
    child.on('message', receive);
    child.once('exit', lost); child.once('error', lost); child.once('disconnect', lost);
    signal?.addEventListener('abort', cancel, { once: true });
    child.send(workerRequest.parse(input.payload), error => { if (error) lost(); });
    if (signal?.aborted) cancel();
  });
}

function workerFailure({ reply, type, signal }: { reply: Reply; type: string; signal?: AbortSignal }) {
  if (signal?.aborted) return { error: signal.reason as unknown };
  if (reply.type === 'failed') return { error: new Refusal('unavailable', reply.message) };
  if (reply.type !== type) return { error: new Refusal('unavailable', 'The assistant returned an unexpected reply.') };
}

function disconnect(child: ChildProcess) {
  child.disconnect();
  const deadline = setTimeout(() => child.kill('SIGTERM'), 7000);
  deadline.unref();
  child.once('exit', () => clearTimeout(deadline));
}
