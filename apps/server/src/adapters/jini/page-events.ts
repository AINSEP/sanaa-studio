import type { IncomingMessage, RequestListener } from 'node:http';
import type { ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { registerBrowserObservabilityRoute } from '@jini-ai/http-kit';
import { pageEventsPath } from '@sanaa/contracts';
// @ts-expect-error express ships no types; only Jini's route needs it, as the app to mount on.
import express from 'express';

/** Jini's browser telemetry route, handed requests by the Studio router. */
export function pageEventsHandler({ observability, sameOrigin }: {
  observability: ObservabilityPort; sameOrigin(req: IncomingMessage): boolean;
}): RequestListener {
  const app = express();
  app.disable('x-powered-by');
  const originPolicy = { isSameOrigin: ({ req }: { req: unknown }) => sameOrigin(req as IncomingMessage) };
  registerBrowserObservabilityRoute({ app, path: pageEventsPath, observability, adapter: { originPolicy } });
  return app;
}
