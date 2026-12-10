// Generate features/photocraft/catalog/<version>.json from a photocraft-cli binary in headless MCP mode.
// Usage: pnpm photocraft:catalog -- --program /absolute/path/to/photocraft-cli
// (or set SANAA_PHOTOCRAFT_PATH). The binary runs once with an empty PATH and private, temporary folders.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { classifyCommand } from '../../features/photocraft/src/command-policy.ts';

const flag = process.argv.indexOf('--program');
const program = flag >= 0 ? process.argv[flag + 1] : process.env.SANAA_PHOTOCRAFT_PATH;
if (!program || !isAbsolute(program)) {
  console.error('Pass --program <absolute path to photocraft-cli> or set SANAA_PHOTOCRAFT_PATH.');
  process.exit(2);
}

const root = await mkdtemp(join(tmpdir(), 'photocraft-catalog-'));
try {
  const { version, commands } = await readCommands(program, root);
  const catalog = {
    engine: 'photocraft-cli', version,
    commands: commands.map(entry).sort((left, right) => (left.id < right.id ? -1 : 1)),
  };
  const path = join('features/photocraft/catalog', version + '.json');
  // One command per line keeps engine upgrades reviewable as line diffs.
  const rows = catalog.commands.map(command => '  ' + JSON.stringify(command)).join(',\n');
  await writeFile(path, '{"engine":"photocraft-cli","version":' + JSON.stringify(version) + ',"commands":[\n' + rows + '\n]}\n');
  const allowed = catalog.commands.filter(command => command.allowed).length;
  console.log('Wrote ' + path + ': ' + catalog.commands.length + ' commands, ' + allowed + ' allowed.');
} finally {
  await rm(root, { recursive: true, force: true });
}

/** One catalog row: the engine's ID, label and parameter doc, then Sanaa's classification. */
function entry(command) {
  const verdict = classifyCommand(command.id);
  return { id: command.id, label: command.label, params: command.params, ...verdict };
}

/** Start headless MCP, initialize, list every command with its full row, then close stdin. */
async function readCommands(command, folder) {
  for (const name of ['in', 'out', 'home/tmp']) await mkdir(join(folder, name), { recursive: true });
  const child = spawn(command, ['mcp', '--headless', '--no-gpu', '--automation-read-root', join(folder, 'in'), '--automation-write-root', join(folder, 'out')], {
    cwd: join(folder, 'home'), shell: false, stdio: ['pipe', 'pipe', 'inherit'],
    env: { PATH: '', LANG: 'C', LC_ALL: 'C', HOME: join(folder, 'home'), TMPDIR: join(folder, 'home/tmp') },
  });
  const replies = lines(child);
  const call = async (id, method, params) => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const reply = await replies(id);
    if (reply.error) throw new Error(method + ' failed: ' + JSON.stringify(reply.error));
    return reply.result;
  };
  try {
    const init = await call(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'sanaa-catalog', version: '1' } });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const listed = await call(2, 'tools/call', { name: 'command_list', arguments: { compact: false } });
    if (listed.isError) throw new Error('command_list failed: ' + listed.content?.[0]?.text);
    return { version: init.serverInfo.version, commands: JSON.parse(listed.content[0].text) };
  } finally {
    child.stdin.end();
    setTimeout(() => child.kill('SIGKILL'), 2000).unref();
  }
}

/** Resolve replies by JSON-RPC id from newline-delimited stdout. */
function lines(child) {
  const waiting = new Map();
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      const message = line ? JSON.parse(line) : undefined;
      if (message && waiting.has(message.id)) waiting.get(message.id)(message);
    }
  });
  child.on('exit', () => { for (const [, resolve] of waiting) resolve({ error: 'photocraft-cli exited' }); });
  return id => new Promise(resolve => { waiting.set(id, resolve); });
}
