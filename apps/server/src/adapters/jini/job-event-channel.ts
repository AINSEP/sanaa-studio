import type { ServerResponse } from 'node:http';
import { createSseChannel } from '@jini-ai/http-kit';
import type { JobEventChannel } from '../../ports/job-event-channel.js';

type JobEvent = { kind: 'job'; opaqueCursor: string; data: string };

export function jobEventChannel(res: ServerResponse): JobEventChannel {
  const channel = createSseChannel<JobEvent>({ res }, {
    totalDeadlineMs: 60_000,
    maxQueuedEvents: 8,
    formatEvent: ({ event }) => 'data: ' + event.data + '\n\n',
  });
  return {
    preOpenSignal: channel.preOpenSignal,
    open: channel.open,
    end: channel.end,
    abandon: channel.abandon,
    onClose: callback => channel.onClose({ callback }),
    send: data => channel.enqueue({ event: { kind: 'job', opaqueCursor: '', data } }),
  };
}
