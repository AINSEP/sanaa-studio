/** Jini's test-only chat provider: an outside process plays the model through Jini's `jini-driver` CLI. */
export const externalDriver = 'external-driver';

/** The tools a real CLI sees in tools/list, so the driver starts with the same ones. A server test pins them to Jini's META_TOOLS. */
export const externalDriverTools = ['search_tools', 'describe_tool', 'execute_delegated_tool', 'execute_readonly_delegated_tool', 'wait_for'] as const;

export type ExternalDriverEnvironment = { JINI_EXTERNAL_DRIVER: '1'; JINI_DRIVER_DIR?: string };

/**
 * The driver's variables when this host offers it: opted in, unpackaged and not production. Undefined otherwise. Jini
 * throws when a packaged or production host asks for the driver, so that is decided here, before asking.
 */
export function externalDriverEnvironment(env: NodeJS.ProcessEnv, { electron = false } = {}): ExternalDriverEnvironment | undefined {
  const packaged = electron || Boolean(process.versions.electron) || 'pkg' in process || env.JINI_PACKAGED === '1';
  if (env.JINI_EXTERNAL_DRIVER !== '1' || packaged || env.NODE_ENV === 'production') return undefined;
  return { JINI_EXTERNAL_DRIVER: '1', ...(env.JINI_DRIVER_DIR ? { JINI_DRIVER_DIR: env.JINI_DRIVER_DIR } : {}) };
}
