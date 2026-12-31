import { randomBytes } from 'node:crypto';
import { createNoopObservabilityPort, isNoopObservabilityPort, type ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { createErrorCatalog } from '@jini-ai/core/errors/catalog';
import { mintToolErrorId } from '@jini-ai/core/errors/error-id';
import { createErrorReporter, runOperation } from '@jini-ai/core/errors/reporter';
import { redactSecrets } from '@jini-ai/core/redaction';
import jiniCore from '@jini-ai/core/package.json' with { type: 'json' };
import { CraftFailure } from '@sanaa/craft/job';
import { FFmpegFailure, Refusal, refuse, type Outcome } from '@sanaa/contracts';
import { z } from 'zod';
import { withEngineStderr } from './engine-stderr.js';
import { appVersion } from './version.js';

export const newIncidentId = () => mintToolErrorId({ randomHex: ({ bytes }) => randomBytes(bytes).toString('hex') });

export function createErrors(optional: { observability?: ObservabilityPort } = {}) {
  const observability = optional.observability ?? createNoopObservabilityPort({});
  const logger = { warn: log, error: log };
  const catalog = createErrorCatalog({ sentences: [], scopes: [] });
  const reporter = createErrorReporter({
    catalog, logger, observability: optional.observability ? withEngineStderr(observability, environmentSecrets) : observability, versions: { app: appVersion, jini: jiniCore.version },
    clock: { nowMs: () => Date.now() },
    ids: { newId: newIncidentId },
  });
  return { reporter, observability };
}

function log(required: { message: string }, options?: { meta?: Record<string, unknown> }) {
  // Error details belong to the reporter, not to the process console or response body.
  process.stderr.write(JSON.stringify({ event: 'incident', reference: options?.meta?.errorId, recorded: Boolean(required.message) }) + '\n');
}

export class DataDirectoryError extends Error {
  constructor(options: { cause: unknown }) {
    super('Check that the data directory is writable and unused.', options);
  }
}

export function reportStartupFailure(error: unknown) {
  const dataDirectory = error instanceof DataDirectoryError ? error : undefined;
  const cause = dataDirectory ? dataDirectory.cause : error;
  const { errorId } = createErrors().reporter.record({ error: cause, step: 'Start Studio', operation: 'server.start' });
  const headline = dataDirectory ? 'Studio could not start. ' + dataDirectory.message : 'Studio could not start.';
  process.stderr.write(headline + ' ' + errorId + ' ' + startupDetail(cause) + '\n');
}

function startupDetail(error: unknown) {
  const input = error instanceof z.ZodError ? z.prettifyError(error) : error instanceof Error ? error.message : 'Unknown startup error.';
  // Redact before taking the first line so multiline credentials are matched in full.
  const [line] = redactSecrets({ input }, { exactSecrets: environmentSecrets() }).split(/\r\n?|\n/, 1);
  return line?.trim().slice(0, 500) || 'Unknown startup error.';
}

function environmentSecrets() {
  return Object.entries(process.env)
    .filter(([key]) => /password|passwd|passphrase|secret|token|credential|auth|cookie|api_?key|private_?key|dsn|database_url/i.test(key))
    .map(([, value]) => value);
}

/**
 * Whether this is the request's own abort, for the activity record: its signal is aborted, and what was thrown is the
 * reason itself or the AbortError an API raises for it. `runOperation` judges the operation by the same rule.
 */
export function droppedBy(error: unknown, signal: AbortSignal | undefined) {
  if (!signal?.aborted) return false;
  return error === signal.reason || (error instanceof Error && (error.name === 'AbortError' || error.cause === signal.reason));
}

export async function operation<T>(errors: ReturnType<typeof createErrors>, required: {
  name: string; signal?: AbortSignal; responseStatus?(): number; work(): Promise<Outcome<T>>;
}): Promise<Outcome<T>> {
  const run = await runOperation({
    deps: errors, operation: required.name, step: 'Complete the requested action', scope: 'studio', signal: required.signal,
    fallback: { message: 'The requested action could not be completed.', action: 'Try again, or copy the error reference.' },
    work: async () => {
      const value = await attemptAction(errors, required);
      const reason = failureReason(value, required.responseStatus?.());
      // Record inside the operation scope so the reason and failed span share an id.
      // Refusal messages can echo input. Keep only Studio codes and HTTP statuses.
      // Without a trace there is no span to annotate. A handled refusal must not mint a console incident at each layer.
      if (reason && (value.ok || !value.errorId) && !isNoopObservabilityPort(errors.observability)) {
        errors.reporter.record({ error: new Error(reason), operation: required.name, step: 'Complete the requested action' });
      }
      return value;
    },
    classify: value => {
      const reason = failureReason(value, required.responseStatus?.());
      return reason ? { outcome: 'failed', failed: true } : { outcome: 'completed', failed: false };
    },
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

function failureReason(value: Outcome, status?: number) {
  if (!value.ok) return value.code;
  return status !== undefined && status >= 400 ? 'HTTP ' + status : undefined;
}

async function attemptAction<T>(errors: ReturnType<typeof createErrors>, required: {
  name: string; signal?: AbortSignal; work(): Promise<Outcome<T>>;
}): Promise<Outcome<T>> {
  try { return await required.work(); }
  catch (error) {
    if (error instanceof FFmpegFailure) {
      const { errorId } = errors.reporter.record({ error, operation: required.name, step: 'Process media' });
      return { ok: false, code: error.code, message: error.message, errorId };
    }
    if (error instanceof Refusal) return refuse(error.code, error.message);
    if (error instanceof CraftFailure) return craftOutcome(errors, required.name, error);
    const message = storageMessage(error);
    if (!message || droppedBy(error, required.signal)) throw error;
    const { errorId } = errors.reporter.record({ error, operation: required.name, step: 'Complete the requested action' });
    return { ok: false, code: 'incident', message, errorId };
  }
}

// Extended SQLite codes keep the primary result in the low byte.
export function sqliteStorageCode(error: unknown) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ERR_SQLITE_ERROR') return;
  if (!('errcode' in error) || typeof error.errcode !== 'number') return;
  const primary = error.errcode & 255;
  if ([5, 6, 8, 13].includes(primary)) return primary;
}

const databaseBusy = 'The Studio database is busy. Wait for the other write to finish, then try again.';
const storageFull = 'Storage is full. Free up disk space and try again.';
const notWritable = 'Check that Studio has write permission for the folder, then try again.';
/** SQLite result codes are numbers, file system codes are names. */
const storageMessages = new Map<unknown, string>([[5, databaseBusy], [6, databaseBusy], [13, storageFull], ['ENOSPC', storageFull],
  ['EDQUOT', storageFull], [8, notWritable], ['EROFS', notWritable], ['EACCES', notWritable]]);

function storageMessage(error: unknown) {
  return storageMessages.get(sqliteStorageCode(error) ?? (error instanceof Error && 'code' in error ? error.code : undefined));
}
