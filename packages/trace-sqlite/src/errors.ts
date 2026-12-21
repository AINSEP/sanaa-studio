import { PackagedProviderPluginError } from '@jini-ai/plugins/host/node';

export type TraceUnavailableCode = 'trace_plugin_missing' | 'trace_plugin_digest' | 'trace_plugin_invalid' | 'trace_provider_missing';

/** A trace that cannot start is optional: callers keep running without it and report this by code. */
export class TraceUnavailableError extends Error {
  readonly code: TraceUnavailableCode;

  constructor(required: { code: TraceUnavailableCode; message: string }, optional: ErrorOptions = {}) {
    super(required.message, optional);
    this.name = 'TraceUnavailableError';
    this.code = required.code;
  }
}

const refusals: Record<PackagedProviderPluginError['code'], TraceUnavailableCode> = {
  PROVIDER_PLUGIN_MANIFEST_UNREADABLE: 'trace_plugin_missing',
  PROVIDER_PLUGIN_MANIFEST_INVALID: 'trace_plugin_invalid',
  PROVIDER_PLUGIN_TIER_UNSUPPORTED: 'trace_plugin_invalid',
  PROVIDER_PLUGIN_SDK_RANGE_UNSATISFIED: 'trace_plugin_invalid',
  PROVIDER_PLUGIN_ADMISSION_FAILED: 'trace_plugin_invalid',
  PROVIDER_PLUGIN_LOAD_FAILED: 'trace_plugin_invalid',
  PROVIDER_PLUGIN_ENTRY_MISSING: 'trace_plugin_digest',
  PROVIDER_PLUGIN_INTEGRITY_FAILED: 'trace_plugin_digest',
  PROVIDER_PLUGIN_NOT_CONTRIBUTED: 'trace_provider_missing',
  PROVIDER_PLUGIN_PORT_INVALID: 'trace_provider_missing',
};

/** Jini's plugin host refusals under Sanaa's trace codes. Any other failure is not a refusal and returns undefined. */
export function traceUnavailable(error: unknown): TraceUnavailableError | undefined {
  if (!(error instanceof PackagedProviderPluginError)) return undefined;
  return new TraceUnavailableError({ code: refusals[error.code], message: error.message }, { cause: error });
}
