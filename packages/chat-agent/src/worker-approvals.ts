import { randomUUID } from 'node:crypto';
import type { CliApprovalAnswer, ConfirmCliAction } from '@sanaa/contracts';

const abandoned: CliApprovalAnswer = { confirmed: false, reason: 'abandoned' };

/** The worker's open questions to the owner: each is sent to the server and waits for its answer. */
export function createWorkerApprovals(send: (raw: unknown) => void) {
  const waiting = new Map<string, (answer: CliApprovalAnswer) => void>();
  return {
    answer(ask: string, answer: CliApprovalAnswer) { waiting.get(ask)?.(answer); },
    /** The asker for one turn. `stopped` is the turn's own end, which also withdraws its cards. */
    forTurn(id: string, stopped: AbortSignal): ConfirmCliAction {
      return (request, signal) => {
        const either = AbortSignal.any([signal, stopped]);
        if (either.aborted) return Promise.resolve(abandoned);
        const ask = randomUUID();
        return new Promise(resolve => {
          const settle = (answer: CliApprovalAnswer) => {
            waiting.delete(ask);
            either.removeEventListener('abort', withdraw);
            resolve(answer);
          };
          const withdraw = () => { send({ type: 'approval_withdrawn', id, ask }); settle(abandoned); };
          waiting.set(ask, settle);
          either.addEventListener('abort', withdraw, { once: true });
          send({ type: 'approval', id, ask, request });
        });
      };
    },
  };
}
