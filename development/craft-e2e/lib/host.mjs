import { withoutCredentialEnv } from '@jini-ai/agent-runtime/provider-env';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { build } from 'esbuild';
import { mkdir, mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { repository } from './files.mjs';
import { createStudio } from './studio.mjs';

const args = ['--conditions=@sanaa/source', '--import', 'tsx', 'apps/server/src/main.ts'];
const exited = child => child.exitCode !== null || child.signalCode !== null;

// Keep executable discovery and the OS paths the sandbox relies on, without inheriting Studio configuration.
const runtimeKeys = [
  'PATH', 'Path', 'HOME', 'USERPROFILE', 'SystemRoot', 'SYSTEMROOT', 'SYSTEMDRIVE', 'SystemDrive',
  'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL',
];

/** Studio's chat worker, bundled from the same source as the server so a stale `apps/agent/dist` is never used. */
async function bundleAgent(outfile) {
  await build({ absWorkingDir: repository, entryPoints: ['apps/agent/src/main.ts'], outfile, bundle: true, format: 'esm',
    platform: 'node', conditions: ['@sanaa/source'], logLevel: 'silent',
    banner: { js: "import { createRequire as sanaaCreateRequire } from 'node:module'; const require = sanaaCreateRequire(import.meta.url);" } });
  return outfile;
}

async function launch({ data, driverDir, agent, logPath }) {
  const log = await open(logPath, 'w', 0o600);
  const env = {
    ...withoutCredentialEnv({ env: process.env }, { allowlist: runtimeKeys }),
    SANAA_DATA_DIR: data, SANAA_PORT: '0', SANAA_OPEN_BROWSER: '0', SANAA_TEST_AGENT_SELF_APPROVAL: '0',
    JINI_EXTERNAL_DRIVER: '1', JINI_DRIVER_DIR: driverDir, SANAA_AGENT_ENTRY: agent,
  };
  // The IPC channel makes Studio stop by itself if this process dies without cleaning up.
  const child = spawn(process.execPath, args, { cwd: repository, env, detached: true, stdio: ['ignore', log.fd, log.fd, 'ipc'] });
  await log.close();
  return child;
}

async function ready(child, logPath) {
  for (let attempt = 0; attempt < 600; attempt++) {
    const log = await readFile(logPath, 'utf8');
    const url = /^SANAA_READY (\S+)$/m.exec(log)?.[1];
    if (url) return url;
    if (exited(child)) throw new Error('Studio exited before it was ready:\n' + log.slice(-2000));
    await delay(100);
  }
  throw new Error('Studio was not ready within 60 seconds. See ' + logPath);
}

async function stop(child) {
  if (!child || exited(child)) return;
  const closed = once(child, 'exit');
  child.kill('SIGTERM');
  const forced = setTimeout(() => {
    try { process.kill(-child.pid, 'SIGKILL'); }
    catch { child.kill('SIGKILL'); }
  }, 15_000);
  await closed;
  clearTimeout(forced);
}

/** One throwaway Studio: a new data folder and driver folder, both deleted by `close`. */
export function studioHost({ logPath }) {
  let folder;
  let child;
  let closing;
  return {
    async start(prepare) {
      folder = await mkdtemp(join(tmpdir(), 'studio-'));
      const data = join(folder, 'data');
      const driverDir = join(folder, 'driver');
      await Promise.all([mkdir(data, { mode: 0o700 }), mkdir(driverDir, { mode: 0o700 })]);
      await prepare?.(data);
      const agent = await bundleAgent(join(folder, 'agent.mjs'));
      if (closing) throw new Error('The run is stopping.');
      child = await launch({ data, driverDir, agent, logPath });
      return { studio: createStudio(await ready(child, logPath)), data, driverDir };
    },
    close() {
      closing ??= stop(child).then(() => folder && rm(folder, { recursive: true, force: true }));
      return closing;
    },
  };
}

export function closeOnSignal(close) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(signal, () => { void close().finally(() => process.exit(128 + constants.signals[signal])); });
  }
}
