import { createNativeAgentRuntime, resolveAgentExecutable } from '@jini-ai/agent-runtime';
import { chatAgent, type ChatAgent, type ProviderStatus } from '@sanaa/contracts';
import { opencodeConfiguredEnv } from './environment.js';
import { externalDriver } from './external-driver.js';
import { chatRunEnvironment, pickModel } from './native.js';
import { chatToolOptions, models } from './profile.js';

type NativeId = keyof typeof models;
type Runtime = ReturnType<typeof createNativeAgentRuntime>;
type CliStatus = ProviderStatus & { id: keyof typeof names };
/** The external driver is for tests and has no models, so the picker never lists it. */
const isCli = (row: ProviderStatus): row is CliStatus => row.id !== externalDriver;
type Scan = { providers: ProviderStatus[]; env: NodeJS.ProcessEnv; personal: boolean };

const names = { claude: 'Claude Code', codex: 'Codex CLI', gemini: 'Gemini CLI', opencode: 'OpenCode' } as const;
const authStatus = { 'signed-in': 'ok', 'signed-out': 'missing', unsupported: 'missing', unknown: 'unknown' } as const;

/** The runtimes with the models Jini discovers for them. Sign-in comes from Studio's own stricter inventory. */
export async function listAgents({ providers, env, personal }: Scan): Promise<ChatAgent[]> {
  const runtime = createNativeAgentRuntime({ env });
  try { return await Promise.all(providers.filter(isCli).map(row => agentRow(row, { runtime, env, personal }))); }
  finally { await runtime.dispose({}); }
}

async function agentRow(row: CliStatus, scan: { runtime: Runtime; env: NodeJS.ProcessEnv; personal: boolean }): Promise<ChatAgent> {
  const base = { id: row.id, name: names[row.id], available: row.installed, authStatus: authStatus[row.auth] };
  // Jini's route and picker drop the literal `gemini`; the installed CLI stays visible under its retired label.
  if (row.id === 'gemini') return { ...base, id: 'gemini-cli', version: 'Consumer sign-in retired' };
  if (!row.installed) return base;
  return chatAgent.parse({ ...base, ...await catalog(row.id, scan) });
}

async function catalog(id: NativeId, { runtime, env, personal }: { runtime: Runtime; env: NodeJS.ProcessEnv; personal: boolean }) {
  const def = runtime.getAgentDef({ id });
  if (!def) return {};
  const configuredEnv = opencodeConfiguredEnv(env);
  const executable = resolveAgentExecutable({ def }, { env, configuredEnv }) ?? def.bin;
  const { settingSources, settings } = chatToolOptions(id, { personal });
  const context = { executable, cwd: process.cwd(), env: chatRunEnvironment(id, env, personal), settingSources, settings };
  const found = await runtime.probeAgentModels({ def }, { configuredEnv, context });
  const rows = offered(id, found.models ?? []);
  return {
    models: rows, modelCatalog: found.catalog && { ...found.catalog, models: [], diagnostics: [] }, ...efforts(def, rows),
    supportsCustomModel: id !== 'opencode' && def.supportsCustomModel !== false,
    supportsConcreteModelSelection: def.supportsConcreteModelSelection,
    defaultModelResolution: unpicked(id, rows, found.catalog?.launchFingerprint),
  };
}

/** OpenCode has no effort control in Studio. */
function efforts(def: NonNullable<ReturnType<Runtime['getAgentDef']>>, rows: Parameters<NonNullable<typeof def.deriveReasoningOptions>>[0]['models']) {
  if (def.id === 'opencode') return {};
  const offeredEfforts = def.deriveReasoningOptions?.({ models: rows }) ?? def.reasoningOptions;
  return offeredEfforts?.length ? { reasoningOptions: offeredEfforts, defaultReasoning: def.defaultReasoning } : {};
}

function offered<Row extends { id: string }>(id: NativeId, rows: readonly Row[]) {
  return id === 'opencode' ? rows.filter(row => row.id.startsWith('subq/')) : [...rows];
}

/** What a turn without a pick launches, so the picker shows that model rather than the list's first. */
function unpicked(id: NativeId, rows: readonly { id: string; identityKind?: string; resolvedId?: string }[], fingerprint = '') {
  const pin = models[id];
  const listed = rows.find(row => row.id === (id === 'opencode' ? pin : pickModel(pin, rows)));
  if (!listed) return;
  const concrete = listed.identityKind === 'alias' ? listed.resolvedId : listed.id;
  return concrete ? { status: 'resolved' as const, id: concrete, selectionId: listed.id, source: 'config-file' as const,
    resolvedAt: new Date().toISOString(), launchFingerprint: fingerprint } : undefined;
}
