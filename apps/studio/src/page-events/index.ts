import { createBrowserObservabilityPort, installGlobalErrorReporting, type GlobalErrorTarget } from '@jini-ai/diagnostics/observability';
import { createErrorCatalog } from '@jini-ai/core/errors/catalog';
import { mintToolErrorId } from '@jini-ai/core/errors/error-id';
import { createErrorReporter } from '@jini-ai/core/errors/reporter';
import { installWebObservability } from '@jini-ai/ui';
import { pageEventsPath } from '@sanaa/contracts';

/**
 * Sends what the page sees go wrong, and how it performs, to the server's local trace through Jini's browser port.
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
  installWebObservability({ reporter: (name, properties = {}) => {
    const operation = port.trackOperation({ name: 'ui.' + name, attributes: labels(properties) });
    operation.end({ outcome: 'observed', failed: false, attributes: {} });
  } });
  return { reporter, flush: port.flush };
}

// Jini takes the browser's own console report over, so the incident is written here instead.
function log({ message }: { message: string }, options?: { meta?: Record<string, unknown> }) {
  console.error(message, options?.meta ?? '');
}

function randomHex({ bytes }: { bytes: number }) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function labels(properties: Record<string, unknown>): Record<string, string | number> {
  return Object.fromEntries(Object.entries(properties).filter((entry): entry is [string, string | number] =>
    typeof entry[1] === 'string' || typeof entry[1] === 'number'));
}
