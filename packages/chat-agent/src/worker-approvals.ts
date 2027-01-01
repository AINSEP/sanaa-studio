import type { z } from 'zod';
import type { workerReply, workerRequest } from './worker-messages.js';
import { randomUUID } from 'node:crypto';
import type { CliApprovalAnswer, ConfirmCliAction } from '@sanaa/contracts';

const abandoned: CliApprovalAnswer = { confirmed: false, reason: 'abandoned' };

type Question = Extract<z.output<typeof workerReply>, { type: 'approval' }>;
type Answer = Extract<z.output<typeof workerRequest>, { type: 'approval' }>;
type Address = Pick<Question, 'id' | 'ask'>;
/** The server's end of the worker channel: all a card needs to send its answer back. */
type WorkerChannel = { connected: boolean; send(message: Answer, done: (error: Error | null) => void): unknown };

function pendingQuestions<T>() {
  const entries = new Map<string, T>();
  const key = ({ id, ask }: Address) => JSON.stringify([id, ask]);
  return {
    open(address: Address, value: T) { entries.set(key(address), value); },
    take(address: Address) {
      const name = key(address);
      const value = entries.get(name);
      entries.delete(name);
      return value;
    },
    close(end: (value: T) => void) {
      const pending = [...entries.values()];
      entries.clear();
      pending.forEach(end);
    },
  };
}

/** The worker's open questions to the owner: each is sent to the server and waits for its answer. */
export function createWorkerApprovals(send: (raw: unknown) => void) {
  const waiting = pendingQuestions<(answer: CliApprovalAnswer) => void>();
  return {
    answer(reply: Answer) { waiting.take(reply)?.(reply.answer); },
    /** The asker for one turn. `stopped` is the turn's own end, which also withdraws its cards. */
    forTurn(id: string, stopped: AbortSignal): ConfirmCliAction {
      return (request, signal) => {
        const either = AbortSignal.any([signal, stopped]);
        if (either.aborted) return Promise.resolve(abandoned);
        const ask = randomUUID();
        return new Promise(resolve => {
          const settle = (answer: CliApprovalAnswer) => {
            either.removeEventListener('abort', withdraw);
            resolve(answer);
          };
          const withdraw = () => { waiting.take({ id, ask })?.(abandoned); send({ type: 'approval_withdrawn', id, ask }); };
          waiting.open({ id, ask }, settle);
          either.addEventListener('abort', withdraw, { once: true });
          send({ type: 'approval', id, ask, request });
        });
      };
    },
  };
}

/** The cards one request has open. Each ends when answered, when the worker withdraws it, or with the request. */
export function ownerCards({ child, id, signal, confirm }: { child: WorkerChannel; id: string; signal?: AbortSignal; confirm?: ConfirmCliAction }) {
  const open = pendingQuestions<AbortController>();
  const answer = (ask: string, value: CliApprovalAnswer) => {
    if (!open.take({ id, ask })) return;
    if (child.connected) child.send({ type: 'approval', id, ask, answer: value }, () => undefined);
  };
  return {
    ask({ ask, request }: Question) {
      const card = new AbortController();
      open.open({ id, ask }, card);
      if (!confirm) return answer(ask, abandoned);
      const ends = signal ? AbortSignal.any([signal, card.signal]) : card.signal;
      void confirm(request, ends).then(value => answer(ask, value), () => answer(ask, abandoned));
    },
    withdraw(address: Address) { open.take(address)?.abort(); },
    close() { open.close(card => card.abort()); },
  };
}
