export type TraceUnavailableCode = 'trace_plugin_missing' | 'trace_plugin_digest' | 'trace_plugin_invalid' | 'trace_provider_missing';

/** A trace that cannot start is optional: callers keep running without it and report this by code. */
export class TraceUnavailableError extends Error {
  readonly code: TraceUnavailableCode;

  constructor(required: { code: TraceUnavailableCode; message: string }) {
    super(required.message);
    this.name = 'TraceUnavailableError';
    this.code = required.code;
  }
}
