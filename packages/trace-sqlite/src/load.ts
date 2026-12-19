import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PLUGIN_PROVIDER_CAPABILITY } from '@jini-ai/core/contracts/plugin-sdk';
import { isNonArrayRecord } from '@jini-ai/core/records';
import { buildCapabilityScopedSdk, createPluginContributionCapture, createPluginContributionRegistry, createPluginProviderHost } from '@jini-ai/plugins/host';
import { readDefinedPlugin } from '@jini-ai/plugins/runtime/plugin-export';
import { TraceUnavailableError } from './errors.js';

const PACKAGE = '@jini-ai/provider-plugins/observability-sqlite-trace';
const ENTRY = 'server/index.mjs';

type TraceManifest = Parameters<typeof createPluginContributionCapture>[0]['manifest'];
type TracePlugin = NonNullable<ReturnType<typeof readDefinedPlugin>>;

/**
 * Loads the SQLite trace plugin without a plugin site or catalog: resolve its manifest, check the
 * entry digest, import it, and register its two providers with a headless provider host.
 */
export async function loadTracePlugin(_required: Record<string, never> = {}, optional: { manifestPath?: string } = {}) {
  const manifestPath = optional.manifestPath ?? resolveManifest();
  const manifest = await readManifest(manifestPath);
  const entry = await verifyEntry({ manifestPath, manifest });
  const plugin = await importPlugin(entry);
  return createHost({ manifest, plugin });
}

function missingPlugin(): TraceUnavailableError {
  return new TraceUnavailableError({ code: 'trace_plugin_missing', message: 'SQLite tracing needs @jini-ai/provider-plugins 0.7.16 or later.' });
}

function invalidPlugin(message: string): TraceUnavailableError {
  return new TraceUnavailableError({ code: 'trace_plugin_invalid', message });
}

function digestMismatch(file: string): TraceUnavailableError {
  return new TraceUnavailableError({ code: 'trace_plugin_digest', message: `The SQLite trace plugin's ${file} does not match its manifest integrity digest.` });
}

function isFileError(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  return error.code === 'MODULE_NOT_FOUND' || error.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' || error.code === 'ENOENT';
}

function resolveManifest(): string {
  try {
    return createRequire(import.meta.url).resolve(PACKAGE);
  } catch (error) {
    if (isFileError(error)) throw missingPlugin();
    throw error;
  }
}

async function readManifest(path: string): Promise<TraceManifest> {
  const text = await readFile(path, 'utf8').catch(error => {
    if (isFileError(error)) throw missingPlugin();
    throw error;
  });
  let parsed: unknown;
  try { parsed = JSON.parse(text); }
  catch { throw invalidPlugin('The SQLite trace plugin manifest is not valid JSON.'); }
  if (!isManifest(parsed)) throw invalidPlugin('The SQLite trace plugin manifest is invalid.');
  return parsed;
}

function isManifest(value: unknown): value is TraceManifest {
  const candidate = { value };
  if (!isNonArrayRecord(candidate)) return false;
  const { id, tier, capabilities, integrity } = candidate.value;
  const digests = { value: integrity };
  return typeof id === 'string' && tier === 'tier-3' && Array.isArray(capabilities)
    && isNonArrayRecord(digests) && Object.values(digests.value).every(entry => typeof entry === 'string');
}

async function verifyEntry(required: { manifestPath: string; manifest: TraceManifest }): Promise<string> {
  const entry = join(dirname(required.manifestPath), ENTRY);
  const bytes = await readFile(entry).catch(error => {
    if (isFileError(error)) throw digestMismatch(ENTRY);
    throw error;
  });
  const expected = required.manifest.integrity[ENTRY];
  const actual = 'sha256-' + createHash('sha256').update(bytes).digest('hex');
  if (!expected || actual !== expected) throw digestMismatch(ENTRY);
  return entry;
}

async function importPlugin(entry: string): Promise<TracePlugin> {
  const plugin = readDefinedPlugin({ moduleValue: await import(pathToFileURL(entry).href) });
  if (!plugin) throw invalidPlugin('The SQLite trace plugin has no setup definition.');
  return plugin;
}

function unavailable(): never {
  throw invalidPlugin('The SQLite trace host supports only provider registration.');
}

async function createHost({ manifest, plugin }: { manifest: TraceManifest; plugin: TracePlugin }) {
  const capture = createPluginContributionCapture({ manifest });
  const sdk = buildCapabilityScopedSdk({
    pluginId: manifest.id,
    capabilities: manifest.capabilities.filter(capability => capability === PLUGIN_PROVIDER_CAPABILITY),
    pluginSdkBinding: {
      hookIds: [], beforeSaveHook: 'beforeSave', hookSemantics: {}, runtimeSdkVersion: '1.0.0',
      readDefinedPlugin, buildSdk: ({ sdk }) => sdk, definePlugin: definition => ({ definition }),
    },
    coreDeps: { providers: capture.providers, getCurrentEntry: unavailable, writeExtField: unavailable, attachFilter: unavailable },
  });
  await plugin.definition.setup(sdk);
  const registry = createPluginContributionRegistry({});
  registry.replace({ contributions: capture.seal({ sdk }) });
  const validate = ({ provider }: { provider: unknown }) => (typeof provider === 'object' && provider ? undefined : 'expected a port');
  return createPluginProviderHost({
    contributions: registry,
    contracts: [{ contract: 'ai_trace', validate }, { contract: 'observability', validate }],
  });
}
