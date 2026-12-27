// Generate features/<engine>/catalog/<version>.json from the engine's confined headless MCP session.
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { catalogFile } from '../../packages/craft/src/catalog.ts';
import { createConfinement } from '../../apps/server/src/adapters/craft/confined.ts';
import { readCatalog } from '../../apps/server/src/adapters/craft/headless.ts';
import { parseEngineVersion } from '../../apps/server/src/adapters/craft/version.ts';
import { photoProtocol } from '../../apps/server/src/adapters/photocraft/program.ts';

// LightCraft's headless mode takes no folder flags and lists every command without arguments.
const lightProtocol = {
  label: 'LightCraft', serverName: 'lightcraft', args: () => ['mcp', '--headless'],
  catalog: { name: 'command_list', arguments: {} },
  messages: { timeout: 'The engine catalog timed out.', overflow: 'The engine catalog printed too much output.', refused: 'The engine stopped.' },
};
const protocols = new Map([
  ['photocraft', { executable: 'photocraft-cli', protocol: photoProtocol }],
  ['lightcraft', { executable: 'lightcraft-cli', protocol: lightProtocol }],
]);

function descriptor(engine) {
  return protocols.get(engine) ?? {
    executable: engine,
    protocol: {
      label: engine, serverName: engine,
      args: ({ input, output }) => ['mcp', '--headless', '--automation-read-root', input, '--automation-write-root', output],
      catalog: { name: 'command_list', arguments: { compact: false } },
      messages: { timeout: 'The engine catalog timed out.', overflow: 'The engine catalog printed too much output.', refused: 'The engine stopped.' },
    },
  };
}

export async function generateCatalog({ engine, program }) {
  if (!/^[a-z][a-z0-9-]*$/.test(engine ?? '') || !program || !isAbsolute(program)) {
    throw new Error('Pass --engine <id> --program <absolute path>.');
  }
  const command = await realpath(program);
  const base = await mkdtemp(join(tmpdir(), engine + '-catalog-'));
  try {
    // The sandbox accepts a job only when its folder lies inside `<confinement root>/work`.
    const root = join(base, 'work', 'catalog');
    const { executable, protocol } = descriptor(engine);
    const folders = { input: join(root, 'in'), output: join(root, 'out'), home: join(root, 'home') };
    await Promise.all([folders.input, folders.output, join(folders.home, 'tmp')].map(path => mkdir(path, { recursive: true, mode: 0o700 })));
    const confinement = createConfinement({ root: base, label: protocol.label });
    const result = await readCatalog({ command, folders, protocol, confinement, client: 'sanaa-catalog', signal: AbortSignal.timeout(180_000) });
    const catalog = catalogFile.parse({ engine: executable, ...result });
    const { version } = parseEngineVersion(executable + ' ' + catalog.version);
    if (version !== catalog.version) throw new Error('The catalog reported an invalid version.');
    const path = join('features', engine, 'catalog', version + '.json');
    await mkdir(dirname(path), { recursive: true });
    await writeCatalog(path, catalog);
    console.log('Wrote ' + path + ': ' + catalog.commands.length + ' commands.');
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

function writeCatalog(path, { engine, version, commands }) {
  const sorted = commands.toSorted((left, right) => left.id < right.id ? -1 : Number(left.id > right.id));
  const rows = sorted.map(command => '  ' + JSON.stringify(command)).join(',\n');
  return writeFile(path, '{"engine":' + JSON.stringify(engine) + ',"version":' + JSON.stringify(version) + ',"commands":[\n' + rows + '\n]}\n');
}

export function arg(name) {
  const index = process.argv.indexOf(name, 2);
  return index < 0 ? undefined : process.argv[index + 1];
}

if (import.meta.main) {
  await generateCatalog({ engine: arg('--engine'), program: arg('--program') }).catch(error => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
