import { resolveAgentExecutable, type NativeAgentRuntime, type ProbedAgentModels } from '@jini-ai/agent-runtime';
import { concreteModelOptions } from '@jini-ai/agent-runtime/model-selection';
import type { RuntimeAgentDef, RuntimeBuildOptions } from '@jini-ai/core/contracts/agents';
import { opencodeConfiguredEnv } from './environment.js';

type CatalogRequest = {
  runtime: NativeAgentRuntime; def: RuntimeAgentDef; env: NodeJS.ProcessEnv; cwd: string;
  policy: Pick<RuntimeBuildOptions, 'settingSources' | 'settings'>;
  runEnv?: NodeJS.ProcessEnv;
};

/** The CLI's listed rows, catalog facts and default in this launch context. */
export async function modelCatalog({ runtime, def, env, cwd, policy, runEnv }: CatalogRequest): Promise<ProbedAgentModels> {
  const configuredEnv = opencodeConfiguredEnv(env);
  const executable = resolveAgentExecutable({ def }, { env, configuredEnv }) ?? def.bin;
  const { settingSources, settings } = policy;
  const context = { executable, cwd, env: runEnv ?? env, settingSources, settings };
  return runtime.probeAgentModels({ def }, { configuredEnv, context });
}

export function concreteLaunchModel(def: RuntimeAgentDef, found?: ProbedAgentModels) {
  // Jini needs a concrete model for restricted runs and effort validation, including on resume.
  // A session id alone cannot supply it. Keep the fallback local to launch, never report it as the CLI default.
  const resolution = found?.defaultModelResolution;
  if (resolution?.status === 'resolved') return resolution.id;
  return concreteModelOptions({ models: found?.models })[0]?.id ?? concreteModelOptions({ models: def.fallbackModels })[0]?.id;
}

/** Only a live listing can authorize Studio to choose a SubQ model on the owner's behalf. */
export function subqModel(found: ProbedAgentModels) {
  if (found.source !== 'live') return;
  const rows = found.models.filter(row => row.id.startsWith('subq/') && row.identityKind === 'concrete');
  const resolution = found.defaultModelResolution;
  if (resolution?.status === 'resolved' && rows.some(row => row.id === resolution.id)) return resolution.id;
  return rows[0]?.id;
}
