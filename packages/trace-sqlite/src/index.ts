import type { AiTraceSink } from '@jini-ai/core/contracts/ai-trace';
import type { ObservabilitySignalSink } from '@jini-ai/core/contracts/observability-module';
import type { ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { loadPackagedProviderPlugins } from '@jini-ai/plugins/host/node';
import { openDefaultLocalTrace } from '@jini-ai/provider-plugins/observability-sqlite-trace/default';
import { openSqliteTrace as openPackagedTrace, openSqliteTraceDatabase, openSqliteTraceReadConnection } from '@jini-ai/provider-plugins/observability-sqlite-trace/load';
import { dirname, join } from 'node:path';
import { traceUnavailable } from './errors.js';

/** `local` is the default-on trace in the data directory; without it the path is an explicit dev/test trace. */
export type TraceSettings = { path: string; scenario: string; commit: string; local?: boolean };

type TracePorts = { aiTrace: AiTraceSink; observability: ObservabilityPort; signals?: ObservabilitySignalSink };

/** Where the default-on trace lives inside a data directory. */
export function localTracePath(dataDir: string): string {
  return join(dataDir, 'traces', 'sanaa.sqlite');
}

/**
 * Opens the trace either setting names. The default-on local trace (owner decision 2026-12-20) uses Jini's helper with
 * its 7-day, 50 MB retention and never stops startup: without a working SQLite driver it returns undefined after
 * Jini's one warning. An explicit dev/test trace still fails loudly.
 */
export async function openTrace(required: { settings: TraceSettings },
  optional: { onFailure?(error: unknown): void } = {}): Promise<(TracePorts & { close(): Promise<void> }) | undefined> {
  const { settings } = required;
  if (!settings.local) return openSqliteTrace({ settings }, optional);
  const trace = openDefaultLocalTrace({ appName: 'sanaa', dataDir: dirname(settings.path) }, { path: settings.path, open: openSqliteTraceDatabase, openReader: openSqliteTraceReadConnection });
  // Jini's helper reports its own write failures, once, as an OBSERVABILITY_SQLITE_UNAVAILABLE warning.
  return trace && { aiTrace: trace.aiTraceSink, observability: trace.observability, signals: trace.signals, close: () => trace.close() };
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
