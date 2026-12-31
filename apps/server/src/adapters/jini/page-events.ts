import type { RequestListener } from 'node:http';
import type { ObservabilityPort } from '@jini-ai/core/contracts/observability';
import type { ObservabilitySignalSink } from '@jini-ai/core/contracts/observability-module';
import { createNodeDispatcher } from '@jini-ai/http-kit/node-bridge';
import { mountObservabilityRoutes } from '@jini-ai/observability/routes';
import { pageEventsPath } from '@sanaa/contracts';

/** Called after the Studio router checks the origin and local access. Only the browser ingress is mounted. */
export function pageEventsHandler(ingest: { observability: ObservabilityPort; signals?: ObservabilitySignalSink }, usage: { views(batch: unknown): void }): RequestListener {
  const dispatcher = createNodeDispatcher({});
  mountObservabilityRoutes({
    reader: { readExamples: ingestOnly, readTimings: ingestOnly, readSlowest: ingestOnly },
    host: { mount(route) {
      if (route.access === 'ingest') dispatcher.server.route({ ...route, path: pageEventsPath, async handler(input) {
        // Jini discards unknown fields. Check the original shape only after its bounded ingress accepts the batch.
        const original = input.request.clone();
        const response = await route.handler(input);
        if (response.ok) await original.json().then(batch => usage.views(batch)).catch(() => {});
        else void original.body?.cancel().catch(() => {});
        return response;
      } });
    } },
  }, { ingest, origin: { originPolicy: { isSameOrigin: () => true } } });
  return (incoming, out) => { void dispatcher.handle({ incoming, out }); };
}

function ingestOnly(): never {
  throw new Error('Studio mounts only the browser ingress.');
}
