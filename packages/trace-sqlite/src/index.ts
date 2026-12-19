import type { AiTraceSink } from '@jini-ai/core/contracts/ai-trace';
import type { ObservabilityPort } from '@jini-ai/core/contracts/observability';
import { TraceUnavailableError } from './errors.js';
import { loadTracePlugin } from './load.js';
import { openTraceDatabase } from './sql/open.js';

export type TraceSettings = { path: string; scenario: string; commit: string };

type TraceLease = { readonly port: unknown; dispose(required: Record<string, never>): Promise<void> };
type TraceHost = { dispose(required: Record<string, never>): Promise<void> };
type TracePorts = { aiTrace: AiTraceSink; observability: ObservabilityPort };

/** Opens the dev/test trace file and both plugin providers; tracing is optional and off unless a path is set. */
export async function openSqliteTrace(required: { settings: TraceSettings },
  optional: { onFailure?(error: unknown): void; manifestPath?: string } = {}): Promise<TracePorts & { close(): Promise<void> }> {
  const host = await loadTracePlugin({}, optional.manifestPath === undefined ? {} : { manifestPath: optional.manifestPath });
  let ai: TraceLease | undefined;
  let observability: TraceLease | undefined;
  try {
    const { path, scenario, commit } = required.settings;
    const input = { path, app: 'sanaa', scenario, commit, capture: 'full' };
    const factoryOptions = { open: openTraceDatabase, exactSecrets: [], onFailure: ({ error }: { error: unknown }) => optional.onFailure?.(error) };
    ai = await host.initialize({ contract: 'ai_trace', id: 'sqlite_trace', input }, { factoryOptions });
    observability = await host.initialize({ contract: 'observability', id: 'sqlite_trace', input }, { factoryOptions });
    const leases = ai && observability ? { ai, observability } : undefined;
    if (!leases) throw missingProviders();
    const ports = portsOf(leases);
    if (!ports) throw missingProviders();
    return { aiTrace: ports.aiTrace, observability: ports.observability, close: () => closeTrace({ ...leases, host }) };
  } catch (error) {
    await releaseBoot({ ai, observability, host });
    throw error;
  }
}

function portsOf(required: { ai: TraceLease; observability: TraceLease }): TracePorts | undefined {
  const aiTrace = required.ai.port;
  const observability = required.observability.port;
  if (!isAiTraceSink(aiTrace) || !isObservabilityPort(observability)) return undefined;
  return { aiTrace, observability };
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isAiTraceSink(value: unknown): value is AiTraceSink {
  return isObject(value) && typeof Reflect.get(value, 'record') === 'function';
}

function isObservabilityPort(value: unknown): value is ObservabilityPort {
  const members = ['trackRequest', 'trackDbQuery', 'trackOutboundCall', 'trackAgentRun', 'trackOperation', 'reportError', 'metric'];
  return isObject(value) && members.every(name => typeof Reflect.get(value, name) === 'function');
}

/** Best-effort release after a failed boot: one provider that cannot dispose must not block the others. */
async function settle(steps: readonly (() => Promise<void> | undefined)[]): Promise<void> {
  for (const step of steps) {
    try {
      await step();
    } catch {
      // A failing disposer must not prevent cleanup of the remaining resources.
    }
  }
}

function releaseBoot(required: { ai?: TraceLease; observability?: TraceLease; host: TraceHost }): Promise<void> {
  return settle([() => required.ai?.dispose({}), () => required.observability?.dispose({}), () => required.host.dispose({})]);
}

function missingProviders(): TraceUnavailableError {
  return new TraceUnavailableError({ code: 'trace_provider_missing', message: 'The SQLite trace plugin did not provide both trace providers.' });
}

async function closeTrace(required: { ai: TraceLease; observability: TraceLease; host: TraceHost }): Promise<void> {
  const failures: unknown[] = [];
  for (const step of [() => required.ai.dispose({}), () => required.observability.dispose({}), () => required.host.dispose({})]) {
    try { await step(); }
    catch (error) { failures.push(error); }
  }
  if (failures.length) throw new AggregateError(failures, 'Could not close the SQLite trace');
}
