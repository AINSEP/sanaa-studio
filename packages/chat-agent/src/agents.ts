import { createNativeAgentRuntime, type ProbedAgentModels } from '@jini-ai/agent-runtime';
import { chatAgent, type ChatAgent, type ProviderStatus } from '@sanaa/contracts';
import { modelCatalog } from './model-catalog.js';
import { externalDriver } from './external-driver.js';
import { chatRunEnvironment } from './native.js';
import { chatToolOptions, models } from './profile.js';

type NativeId = keyof typeof models;
type Runtime = ReturnType<typeof createNativeAgentRuntime>;
type CliStatus = ProviderStatus & { id: keyof typeof names };
/** The external driver is for tests and has no models. The retired provider is listed separately without probing for models. */
const isCli = (row: ProviderStatus): row is CliStatus => row.id !== externalDriver && row.id !== 'gemini';
type Scan = { providers: ProviderStatus[]; env: NodeJS.ProcessEnv; personal: boolean };

const names = { claude: 'Claude Code', codex: 'Codex CLI', opencode: 'OpenCode' } as const;
const authStatus = { 'signed-in': 'ok', 'signed-out': 'missing', unsupported: 'missing', unknown: 'unknown' } as const;

/** The runtimes with the models Jini discovers for them. Sign-in comes from Studio's own stricter inventory. */
export async function listAgents({ providers, env, personal }: Scan): Promise<ChatAgent[]> {
  const runtime = createNativeAgentRuntime({ env });
  try {
    const rows = await Promise.all(providers.filter(isCli).map(row => agentRow(row, { runtime, env, personal })));
    const retired = providers.find(row => row.auth === 'unsupported' && row.id === 'gemini');
    if (retired) rows.push({ id: retired.id, name: 'Gemini CLI', available: false,
      authStatus: 'missing', retiredReason: 'Consumer sign-in retired' });
    return rows;
  }
  finally { await runtime.dispose({}); }
}

async function agentRow(row: CliStatus, scan: { runtime: Runtime; env: NodeJS.ProcessEnv; personal: boolean }): Promise<ChatAgent> {
  const base = { id: row.id, name: names[row.id], available: row.installed, authStatus: authStatus[row.auth] };
  if (!row.installed) return base;
  return chatAgent.parse({ ...base, ...await catalog(row.id, scan) });
}

async function catalog(id: NativeId, { runtime, env, personal }: { runtime: Runtime; env: NodeJS.ProcessEnv; personal: boolean }) {
  const def = runtime.getAgentDef({ id });
  if (!def) return {};
  const found = await modelCatalog({ runtime, def, env, cwd: process.cwd(),
    policy: chatToolOptions(id, { personal }), runEnv: chatRunEnvironment(id, env, personal) });
  const rows = [...found.models ?? []];
  return {
    models: rows, modelCatalog: found.catalog && { ...found.catalog, models: [], diagnostics: [] }, ...efforts(def, rows),
    supportsCustomModel: def.supportsCustomModel !== false,
    supportsConcreteModelSelection: def.supportsConcreteModelSelection,
    defaultModelResolution: unpicked(id, found),
  };
}

/** OpenCode has no effort control in Studio. */
function efforts(def: NonNullable<ReturnType<Runtime['getAgentDef']>>, rows: Parameters<NonNullable<typeof def.deriveReasoningOptions>>[0]['models']) {
  if (def.id === 'opencode') return {};
  const offeredEfforts = def.deriveReasoningOptions?.({ models: rows }) ?? def.reasoningOptions;
  return offeredEfforts?.length ? { reasoningOptions: offeredEfforts, defaultReasoning: def.defaultReasoning } : {};
}

/** What a turn without a pick launches, so the picker shows that model rather than the list's first. */
export function unpicked(id: NativeId, found: ProbedAgentModels): ChatAgent['defaultModelResolution'] {
  const resolution = found.defaultModelResolution;
  if (id !== 'opencode') {
    if (resolution?.status !== 'resolved') return;
    return { ...resolution, selectionId: resolution.selectionId ?? resolution.id, source: 'config-file' };
  }
  const listed = found.models.find(row => row.id === models.opencode);
  if (!listed) return;
  return { status: 'resolved', id: listed.id, selectionId: listed.id, source: 'config-file',
    resolvedAt: new Date().toISOString(), launchFingerprint: found.catalog?.launchFingerprint ?? '' };
}
