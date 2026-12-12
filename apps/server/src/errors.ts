import { randomBytes } from 'node:crypto';
import { createNoopObservabilityPort, type ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { createErrorCatalog } from '@jini-ai/core/errors/catalog';
import { createErrorReporter, runOperation } from '@jini-ai/core/errors/reporter';
import { CraftFailure } from '@sanaa/craft/job';
import { Refusal, refuse, type Outcome } from '@sanaa/contracts';

export function createErrors(optional: { observability?: ObservabilityPort } = {}) {
  const observability = optional.observability ?? createNoopObservabilityPort({});
  const logger = { warn: log, error: log };
  const catalog = createErrorCatalog({ sentences: [], scopes: [] });
  const reporter = createErrorReporter({
    catalog, logger, observability, versions: { app: '0.1.0', jini: '0.7.16' },
    clock: { nowMs: () => Date.now() },
    ids: { newId: () => 'ERR-' + randomBytes(8).toString('hex').toUpperCase().match(/.{4}/g)!.join('-') },
  });
  return { reporter, observability };
}

function log(required: { message: string }, options?: { meta?: Record<string, unknown> }) {
  // Error details belong to the reporter, not to the process console or response body.
  process.stderr.write(JSON.stringify({ event: 'incident', reference: options?.meta?.errorId, recorded: Boolean(required.message) }) + '\n');
}

export async function operation<T>(errors: ReturnType<typeof createErrors>, required: {
  name: string; work(): Promise<Outcome<T>>;
}): Promise<Outcome<T>> {
  const run = await runOperation({
    deps: errors, operation: required.name, step: 'Complete the requested action', scope: 'studio',
    fallback: { message: 'The requested action could not be completed.', action: 'Try again, or copy the error reference.' },
    work: async () => {
      try { return await required.work(); }
      catch (error) {
        if (error instanceof Refusal) return refuse(error.code, error.message);
        if (error instanceof CraftFailure) return craftOutcome(errors, required.name, error);
        throw error;
      }
    },
    classify: value => ({ outcome: value.ok ? 'completed' : 'refused', failed: false }),
  }, { audience: 'authorized' });
  if (run.ok) return run.value;
  if ('cancelled' in run) return refuse('unavailable', 'The request was cancelled.');
  return { ...refuse('incident', 'The requested action could not be completed. Try again or copy the error reference.'), errorId: run.failure.receipt?.errorId } as Outcome<T>;
}

function craftOutcome(errors: ReturnType<typeof createErrors>, name: string, error: CraftFailure): Outcome<never> {
  const outcome = refuse(error.code, error.message);
  if (error.status < 500) return outcome;
  const { errorId } = errors.reporter.record({ error, operation: name, step: 'Run Craft engine' });
  return { ok: false, code: error.code, message: error.message, errorId };
}
