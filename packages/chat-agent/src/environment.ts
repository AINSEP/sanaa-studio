import { homedir, userInfo } from 'node:os';
import { delimiter, isAbsolute } from 'node:path';
import { createAgentRuntimeState, ensureAgentCapabilities, inspectAgentExecutableResolution, opencodeAgentDef } from '@jini-ai/agent-runtime';
import { readLoginShellEnvironment } from '@jini-ai/platform/child-environment';
import { z } from 'zod';

const launchKeys = z.object({
  PATH: z.string().optional(), Path: z.string().optional(), HOME: z.string().optional(), USERPROFILE: z.string().optional(),
  USER: z.string().optional(), LOGNAME: z.string().optional(), SHELL: z.string().optional(), SystemRoot: z.string().optional(),
  windir: z.string().optional(), ComSpec: z.string().optional(), PATHEXT: z.string().optional(), TMPDIR: z.string().optional(),
  TEMP: z.string().optional(), TMP: z.string().optional(), LANG: z.string().optional(), LC_ALL: z.string().optional(),
  CLAUDE_CONFIG_DIR: z.string().optional(), CODEX_HOME: z.string().optional(), OPENCODE_BIN: z.string().optional(),
});

export function baseEnvironment(env: NodeJS.ProcessEnv) {
  const home = homedir();
  const user = userInfo();
  return launchKeys.parse({ HOME: home, USERPROFILE: home, USER: user.username, SHELL: user.shell ?? undefined, ...env });
}

export async function loginEnvironment(base: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  const raw = await readLoginShellEnvironment({ baseEnv: base, excludedPrefixes: ['SANAA_', 'JINI_'], excludedKeys: [] }).catch(() => base);
  // Project through an allowlist after shell startup so profile-injected API keys never reach the CLI.
  const filtered = launchKeys.parse(raw);
  const launch = launchKeys.parse(base);
  const paths = new Set([base.PATH, base.Path, filtered.PATH, filtered.Path].filter(Boolean).join(delimiter).split(delimiter).filter(Boolean));
  const env = { ...launch, ...filtered, PATH: [...paths].join(delimiter) };
  if (launch.OPENCODE_BIN !== undefined) env.OPENCODE_BIN = launch.OPENCODE_BIN;
  if (env.OPENCODE_BIN !== undefined) {
    env.OPENCODE_BIN = inspectOpencodeExecutable(env).configuredOverridePath ?? undefined;
  }
  return env;
}

export function opencodeConfiguredEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const binary = env.OPENCODE_BIN?.trim();
  return binary && isAbsolute(binary) ? { OPENCODE_BIN: binary } : {};
}

export function inspectOpencodeExecutable(env: NodeJS.ProcessEnv) {
  return inspectAgentExecutableResolution({ def: opencodeAgentDef }, { env, configuredEnv: opencodeConfiguredEnv(env) });
}

export async function opencodeSkipPermissions(env: NodeJS.ProcessEnv, binary: string): Promise<boolean> {
  const state = createAgentRuntimeState({});
  await ensureAgentCapabilities({ def: opencodeAgentDef, launchPath: binary, env }, { state });
  return state.capabilities.get(opencodeAgentDef.id)?.skipPermissions === true;
}
