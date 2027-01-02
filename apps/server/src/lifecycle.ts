import type { Server } from 'node:http';
import { setImmediate, setTimeout as delay } from 'node:timers/promises';

/** The desktop app allows seven seconds for a whole shutdown, and the steps after this one need most of them. */
const writesMs = 2_000;

/**
 * Take no new connections, let the writes already accepted finish, then drop what is still connected. Dropping a
 * connection calls off its request, so doing that first would refuse every write that was waiting its turn.
 */
export async function closeServer(server: Server, { writes, ms = writesMs }: { writes?: (() => Promise<unknown>) | undefined; ms?: number }) {
  const closed = new Promise<void>(resolve => { server.close(() => resolve()); });
  const timer = new AbortController();
  await Promise.race([writes?.(), delay(ms, undefined, { signal: timer.signal }).catch(() => undefined)]);
  timer.abort();
  // The answer of the last write leaves after it.
  await setImmediate();
  server.closeAllConnections();
  await closed;
}

/** Run every cleanup in order, even when an earlier resource fails to close. */
export async function closeInOrder(closers: readonly (() => void | Promise<void>)[]) {
  const failures: unknown[] = [];
  for (const close of closers) {
    try { await close(); }
    catch (error) { failures.push(error); }
  }
  if (failures.length > 0) throw new AggregateError(failures, 'Studio cleanup failed.');
}
