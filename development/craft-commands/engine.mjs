import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createCraftEngine } from '../../apps/server/src/adapters/craft/engine.ts';
import { documentSession } from '../../apps/server/src/adapters/craft/document.ts';
import { callTool, runSession } from '../../apps/server/src/adapters/craft/headless.ts';
import { pinnedProgram, pinnedProtocol, pinnedVersion } from '../../apps/server/src/adapters/craft/pinned.ts';
import { createEngineInstaller } from '../../apps/server/src/adapters/engines/installer.ts';
import { photoDiscovery, photoProtocol } from '../../apps/server/src/adapters/photocraft/program.ts';

const roots = ({ input, output }) => ['--automation-read-root', input, '--automation-write-root', output];
const withoutWindow = folders => ['mcp', ...roots(folders)];
const config = {
  anicraft: ['anicraft_run', 'command', 'anicraft_commands', {}, withoutWindow],
  deckcraft: ['run_command', 'command', 'list_commands', {}, withoutWindow],
  designcraft: ['execute', 'command', 'list_commands', { enabledOnly: false }, withoutWindow],
  effectcraft: ['command_run', 'id', 'command_list', {}, withoutWindow],
  figcraft: ['run_command', 'command', 'list_commands', { brief: false }],
  filmcraft: ['command_run', 'id', 'command_list', { enabled_only: false }, ({ home }) => ['--data-dir', home, 'mcp']],
  lightcraft: ['command_run', 'id', 'command_list', {}, () => ['mcp', '--headless']],
  pdfcraft: ['command_run', 'id', 'command_list', {}, withoutWindow],
  soundcraft: ['execute', 'command', 'list_commands', {}, withoutWindow],
  texturecraft: ['command_run', 'id', 'command_list', {}, ({ input, output }) =>
    ['mcp', '--headless', '--read-root', input, '--write-root', output, '--no-prefs', '--gpu-raytracing', 'false']],
};

function descriptor(release) {
  const id = release.id;
  const protocol = pinnedProtocol({ release, label: id, prefix: id === 'vectorcraft' ? ['--safe-mode'] : [] });
  if (id === 'photocraft') return { protocol: photoProtocol, tool: 'command_run', key: 'id', discovery: photoDiscovery(release) };
  const [tool, key, name, args, launch] = config[id] ?? ['command_run', 'id', 'command_list', {}];
  const discovery = pinnedProgram(release, id);
  return { protocol: { ...protocol, args: launch ?? protocol.args, catalog: { name, arguments: args } }, tool, key, discovery };
}

export async function prepareEngine(root, release, log) {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('The audit targets the pinned Linux x64 builds.');
  const { protocol, tool, key, discovery } = descriptor(release);
  const work = join(root, 'work');
  await mkdir(work, { recursive: true, mode: 0o700 });
  const installer = createEngineInstaller({ root });
  let progress;
  const started = performance.now();
  try {
    await installer.install({ artifact: release, signal: AbortSignal.timeout(600_000), progress: value => { progress = value; } });
    await log({ kind: 'install', ok: true, progress, sha256: installer.build(release).sha256, milliseconds: performance.now() - started });
  } catch (error) {
    await log({ kind: 'install', ok: false, progress, reason: error.message, milliseconds: performance.now() - started });
    throw error;
  }

  const engine = createCraftEngine({ root }, discovery, () => ({}));
  const launch = await engine.launch();
  const verifyVersion = pinnedVersion(release, protocol.label);
  return async ({ stage, observeRequest, observeReply, timeoutMs = 180_000 }, body) => {
    const directory = await realpath(await mkdtemp(join(work, 'command-')));
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const { folders } = await documentSession({ directory, signal });
      const paths = await stage?.(folders) ?? {};
      return await runSession({ ...launch, folders, protocol, signal, verifyVersion, observeRequest, observeReply }, (call, version) =>
        body({
          folders, paths, version, engineDirectory: dirname(launch.command),
          command: (command, params) => ({ name: tool, arguments: { [key]: command, params } }),
          catalog: protocol.catalog,
          ping: () => call('ping', {}, 'Ping'),
          invoke: request => callTool(call, { ...request, label: request.name }, protocol),
        }));
    } finally { await rm(directory, { recursive: true, force: true }); }
  };
}
