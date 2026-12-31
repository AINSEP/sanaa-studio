import { resolveAgentExecutable, type NativeAgentRuntime, type ProbedAgentModels } from '@jini-ai/agent-runtime';
import type { RuntimeAgentDef, RuntimeBuildOptions } from '@jini-ai/core/contracts/agents';
import { opencodeConfiguredEnv } from './environment.js';

type CatalogRequest = {
  runtime: NativeAgentRuntime; def: RuntimeAgentDef; env: NodeJS.ProcessEnv; cwd: string;
  policy: Pick<RuntimeBuildOptions, 'settingSources' | 'settings'>;
  runEnv?: NodeJS.ProcessEnv;
};

/** The CLI's listed rows, catalog facts and default in this launch context. */
export function modelCatalog({ runtime, def, env, cwd, policy, runEnv }: CatalogRequest): Promise<ProbedAgentModels> {
  const configuredEnv = opencodeConfiguredEnv(env);
  const executable = resolveAgentExecutable({ def }, { env, configuredEnv }) ?? def.bin;
  const { settingSources, settings } = policy;
  const context = { executable, cwd, env: runEnv ?? env, settingSources, settings };
  return runtime.probeAgentModels({ def }, { configuredEnv, context });
}
