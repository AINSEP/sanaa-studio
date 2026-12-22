import { createBrowserObservabilityPort, installGlobalErrorReporting, type GlobalErrorTarget } from '@jini-ai/diagnostics/observability';
import { createErrorCatalog } from '@jini-ai/core/errors/catalog';
import { mintToolErrorId } from '@jini-ai/core/errors/error-id';
import { createErrorReporter } from '@jini-ai/core/errors/reporter';
import { pageEventsPath } from '@sanaa/contracts';

/**
 * Sends what the page sees go wrong to the server's local trace through Jini's browser port.
 * The returned reporter is for error boundaries, so a failed view gets an error reference.
 */
export function startPageEvents(target: GlobalErrorTarget, optional: { fetch?: typeof fetch } = {}) {
  const port = createBrowserObservabilityPort({ path: pageEventsPath }, optional);
  const reporter = createErrorReporter({
    catalog: createErrorCatalog({ sentences: [], scopes: [] }), observability: port,
    logger: { warn: log, error: log }, versions: { app: 'studio-page', jini: 'studio-page' },
    clock: { nowMs: () => Date.now() }, ids: { newId: () => mintToolErrorId({ randomHex }) },
  });
  installGlobalErrorReporting({ target, report: () => undefined }, { reporter });
  return { reporter, flush: port.flush };
}

// Jini takes the browser's own console report over, so the incident is written here instead.
function log({ message }: { message: string }, options?: { meta?: Record<string, unknown> }) {
  console.error(message, options?.meta ?? '');
}

function randomHex({ bytes }: { bytes: number }) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}
