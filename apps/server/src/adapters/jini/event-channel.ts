import type { ServerResponse } from 'node:http';
import { createSseChannel } from '@jini-ai/http-kit';
import type { EventChannel } from '../../ports/event-channel.js';

type Queued = { kind: string; opaqueCursor: string; data: string };
type Limits = { totalDeadlineMs?: number; maxQueuedEvents: number };

export function jobEventChannel(res: ServerResponse): EventChannel {
  return eventChannel(res, { totalDeadlineMs: 60_000, maxQueuedEvents: 8 });
}

/**
 * Chat replies have no deadline, and no drop for a backlog. One reply can have 200,001 events waiting (the run's event
 * limit and its ending), when a page reads slowly or attaches late to a long history. A shared stream carries any
 * number of replies, so no smaller number is safe for it. Each run's own event and size limits bound what can wait.
 */
export function chatEventChannel(res: ServerResponse): EventChannel {
  return eventChannel(res, { maxQueuedEvents: Number.MAX_SAFE_INTEGER });
}

function eventChannel(res: ServerResponse, limits: Limits): EventChannel {
  const channel = createSseChannel<Queued>({ res }, {
    ...limits,
    formatEvent: ({ event }) => (event.kind && 'event: ' + event.kind + '\n') + 'data: ' + event.data + '\n\n',
  });
  return {
    preOpenSignal: channel.preOpenSignal,
    open: channel.open,
    end: channel.end,
    abandon: channel.abandon,
    onClose: callback => channel.onClose({ callback }),
    send: (data, name = '') => channel.enqueue({ event: { kind: name, opaqueCursor: '', data } }),
  };
}
