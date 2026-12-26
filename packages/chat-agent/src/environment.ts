import { homedir, userInfo } from 'node:os';
import { delimiter, isAbsolute } from 'node:path';
import { inspectAgentExecutableResolution, opencodeAgentDef } from '@jini-ai/agent-runtime';
import { readLoginShellEnvironment } from '@jini-ai/platform/child-environment';
import { withoutCredentialEnv } from '@jini-ai/agent-runtime/provider-env';

const xdgDirectories = ['XDG_DATA_HOME', 'XDG_CONFIG_HOME'] as const;

const launchKeys = [
  ...xdgDirectories,
  'PATH', 'Path', 'HOME', 'USERPROFILE', 'USER', 'LOGNAME', 'SHELL', 'SystemRoot',
  'windir', 'ComSpec', 'PATHEXT', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'OPENCODE_BIN',
];
const loginKeys = ['PATH', 'Path', 'OPENCODE_BIN', ...xdgDirectories];

export function baseEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const home = homedir();
  const user = userInfo();
  const defaults = { HOME: home, USERPROFILE: home, USER: user.username, SHELL: user.shell ?? undefined };
  return withoutCredentialEnv({ env: { ...defaults, ...env } }, { allowlist: launchKeys });
}

export async function loginEnvironment(base: NodeJS.ProcessEnv): Promise<NodeJS.ProcessEnv> {
  const raw = await readLoginShellEnvironment({ baseEnv: base, excludedPrefixes: ['SANAA_', 'JINI_'], excludedKeys: [] }).catch(() => base);
  // Login profiles may locate executables and standard data directories. Keep the launcher's home and CLI settings.
  const filtered = withoutCredentialEnv({ env: raw }, { allowlist: loginKeys });
  const paths = new Set([base.PATH, base.Path, filtered.PATH, filtered.Path].filter(Boolean).join(delimiter).split(delimiter).filter(Boolean));
  const launch = withoutCredentialEnv({ env: base }, { allowlist: launchKeys });
  // Explicit launch values win if the login profile also supplies a data directory.
  const launchDirectories = withoutCredentialEnv({ env: launch }, { allowlist: xdgDirectories });
  const env: NodeJS.ProcessEnv = { ...launch, ...filtered, ...launchDirectories, PATH: [...paths].join(delimiter) };
  if (launch.OPENCODE_BIN !== undefined) env.OPENCODE_BIN = launch.OPENCODE_BIN;
  if (env.OPENCODE_BIN !== undefined) {
    env.OPENCODE_BIN = inspectOpencodeExecutable(env).configuredOverridePath ?? undefined;
  }
  return env;
}

/**
 * The owner's whole login shell, for a chat with Full CLI access. Studio's own variables and credential-named ones
 * stay out. Read once per worker: a profile that makes a new value on each read would restart the live CLI every turn.
 */
export function createShellEnvironment(base: NodeJS.ProcessEnv, read = readLoginShellEnvironment) {
  let pending: Promise<NodeJS.ProcessEnv> | undefined;
  return (): Promise<NodeJS.ProcessEnv> => pending ??= read({ baseEnv: base, excludedPrefixes: ['SANAA_', 'JINI_'], excludedKeys: [] })
    .then(env => withoutCredentialEnv({ env }))
    .catch(() => {
      pending = undefined;
      return {};
    });
}

export function opencodeConfiguredEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const binary = env.OPENCODE_BIN?.trim();
  const directories = withoutCredentialEnv({ env }, { allowlist: xdgDirectories });
  return binary && isAbsolute(binary) ? { ...directories, OPENCODE_BIN: binary } : directories;
}

export function inspectOpencodeExecutable(env: NodeJS.ProcessEnv) {
  return inspectAgentExecutableResolution({ def: opencodeAgentDef }, { env, configuredEnv: opencodeConfiguredEnv(env) });
}
