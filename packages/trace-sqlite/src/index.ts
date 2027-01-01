import type { AiTraceSink } from '@jini-ai/core/contracts/ai-trace';
import type { ObservabilityReader, ObservabilitySignalSink, ProcessCrashSignal } from '@jini-ai/core/contracts/observability-module';
import type { ObservabilityPort, ProductAnalyticsPort, TraceClearRequest, TraceClearResult } from '@jini-ai/core/contracts/observability';
import { createObservabilityServer, type ProcessSamplingOptions } from '@jini-ai/observability/server';
import { loadPackagedProviderPlugins } from '@jini-ai/plugins/host/node';
import { openDefaultLocalTrace } from '@jini-ai/provider-plugins/observability-sqlite-trace/default';
import { openSqliteTrace as openPackagedTrace, openSqliteTraceDatabase, openSqliteTraceReadConnection } from '@jini-ai/provider-plugins/observability-sqlite-trace/load';
import { watchFatalCrash } from './process.js';
import { dirname, join } from 'node:path';
import { traceUnavailable } from './errors.js';

/** `local` is the default-on trace in the data directory; without it the path is an explicit dev/test trace. */
export type TraceSettings = { path: string; scenario: string; commit: string; local?: boolean; appVersion?: string; role?: string };

type TracePorts = { aiTrace: AiTraceSink; observability: ObservabilityPort; signals?: ObservabilitySignalSink };

/** Where the default-on trace lives inside a data directory. */
export function localTracePath(dataDir: string): string {
  return join(dataDir, 'traces', 'sanaa.sqlite');
}

/** The commit a shipped build was made from; the build writes it in. A run from source has none. */
const buildCommit = process.env.SANAA_BUILD_COMMIT;

/** Keep the existing file and schema. All Studio processes use the same SQLite library and retention. */
export function openLocalTrace({ path, appVersion, role, commit }: { path: string; appVersion?: string; role?: string; commit?: string },
  { sampling, onFailure, localProductAnalytics = true }: { localProductAnalytics?: boolean; sampling?: ProcessSamplingOptions; onFailure?(error: unknown): void } = {}): LocalTrace | undefined {
  // `unknown` is the setting's placeholder, not a commit: leave it off the records.
  const known = commit && commit !== 'unknown' ? commit : buildCommit;
  const location = { appName: 'sanaa', dataDir: dirname(path) };
  const trace = openDefaultLocalTrace(location, {
    capture: 'metadata', localProductAnalytics, recordAiCost: true, path, appVersion, processRole: role, ...(known ? { commit: known } : {}), open: openSqliteTraceDatabase, openReader: openSqliteTraceReadConnection,
    retention: { maxAgeMs: 60 * 24 * 60 * 60_000, maxBytes: 250 * 1_048_576 },
  });
  if (!trace) return;
  const server = sampling && createObservabilityServer({ ...location, openStore: () => trace }, {
    role, sampling, freezes: false, warnings: false, store: { onFailure: ({ error }) => onFailure?.(error) },
  });
  const crashes = watchFatalCrash({ fatal: trace.fatal, appVersion, role });
  return {
    aiTrace: trace.aiTraceSink, observability: trace.observability, signals: trace.signals,
    productAnalytics: trace.productAnalytics, reader: trace.timings, clear: trace.clear, reportFatal: crashes.report,
    async close() { try { await (server ?? trace).close(); } finally { crashes.dispose(); } },
  };
}

export type LocalTrace = TracePorts & {
  productAnalytics?: ProductAnalyticsPort;
  reader: ObservabilityReader;
  clear(request: TraceClearRequest): Promise<TraceClearResult>;
  reportFatal(error: unknown, reason: ProcessCrashSignal['reason']): void;
  close(): Promise<void>;
};

type TraceLease = TracePorts & { close(): Promise<void>; local?: LocalTrace };

/** A missing local driver never stops startup. Explicit dev/test traces still fail loudly. */
export async function openTrace(required: { settings: TraceSettings },
  optional: { sampling?: ProcessSamplingOptions; onFailure?(error: unknown): void } = {}): Promise<TraceLease | undefined> {
  const { settings } = required;
  if (!settings.local) return openSqliteTrace({ settings }, optional);
  const local = openLocalTrace(settings, optional);
  return local && { ...local, local };
}

/** Opens the dev/test trace file and both providers through Jini's integrity-checked loader, tagged with scenario and commit. */
export async function openSqliteTrace(required: { settings: TraceSettings },
  optional: { onFailure?(error: unknown): void; manifestPath?: string } = {}): Promise<TracePorts & { close(): Promise<void> }> {
  const { path, scenario, commit } = required.settings;
  try {
    return await openPackagedTrace(
      { settings: { path, app: 'sanaa', scenario, commit, capture: 'full' }, loadProviders: loadPackagedProviderPlugins }, optional);
  } catch (error) {
    throw traceUnavailable(error) ?? error;
  }
}
