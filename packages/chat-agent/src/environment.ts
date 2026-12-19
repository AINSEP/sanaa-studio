import { homedir, userInfo } from 'node:os';
import { delimiter, isAbsolute } from 'node:path';
import { inspectAgentExecutableResolution, opencodeAgentDef } from '@jini-ai/agent-runtime';
import { readLoginShellEnvironment } from '@jini-ai/platform/child-environment';
import { z } from 'zod';

const launchKeys = z.object({
  PATH: z.string().optional(), Path: z.string().optional(), HOME: z.string().optional(), USERPROFILE: z.string().optional(),
  USER: z.string().optional(), LOGNAME: z.string().optional(), SHELL: z.string().optional(), SystemRoot: z.string().optional(),
  windir: z.string().optional(), ComSpec: z.string().optional(), PATHEXT: z.string().optional(), TMPDIR: z.string().optional(),
  TEMP: z.string().optional(), TMP: z.string().optional(), LANG: z.string().optional(), LC_ALL: z.string().optional(),
  OPENCODE_BIN: z.string().optional(),
});

export function baseEnvironment(env: NodeJS.ProcessEnv) {
  const home = homedir();
  const user = userInfo();
  return launchKeys.parse({ HOME: home, USERPROFILE: home, USER: user.username, SHELL: user.shell ?? undefined, ...env });
}

export async function loginEnvironment(base: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  const raw = await readLoginShellEnvironment({ baseEnv: base, excludedPrefixes: ['SANAA_', 'JINI_'], excludedKeys: [] }).catch(() => base);
  // Login profiles may locate executables, but cannot redirect the home or supply CLI settings.
  const filtered = launchKeys.pick({ PATH: true, Path: true, OPENCODE_BIN: true }).parse(raw);
  const paths = new Set([base.PATH, base.Path, filtered.PATH, filtered.Path].filter(Boolean).join(delimiter).split(delimiter).filter(Boolean));
  const launch = launchKeys.parse(base);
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
