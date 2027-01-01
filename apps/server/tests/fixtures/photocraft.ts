import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Sandbox } from '../../src/adapters/craft/sandbox.js';

/** A JPEG made of headers only: SOI, APP0, APP1 and a progressive start-of-frame at byte 44, then EOI. */
export function jpegBytes(width: number, height: number) {
  const segment = (marker: number, body: Buffer) => {
    const head = Buffer.from([0xff, marker, 0, 0]);
    head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([head, body]);
  };
  const frame = Buffer.alloc(15);
  frame.writeUInt8(8, 0);
  frame.writeUInt16BE(height, 1);
  frame.writeUInt16BE(width, 3);
  frame.writeUInt8(3, 5);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    segment(0xe1, Buffer.alloc(20)), segment(0xc2, frame), Buffer.from([0xff, 0xd9]),
  ]);
}

/** An extended-format WebP header (VP8X) with the given canvas size. */
export function webpBytes(width: number, height: number) {
  const bytes = Buffer.alloc(30);
  bytes.write('RIFF', 0, 'latin1');
  bytes.writeUInt32LE(22, 4);
  bytes.write('WEBPVP8X', 8, 'latin1');
  bytes.writeUInt32LE(10, 16);
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return bytes;
}

/** A PSD file header (RGB, 8 bits) with the given canvas size; enough for Sanaa's checks and the stand-ins. */
export function psdBytes(width: number, height: number) {
  const bytes = Buffer.from('38425053000100000000000000030000000000000000000800030000', 'hex');
  bytes.writeUInt32BE(height, 14);
  bytes.writeUInt32BE(width, 18);
  return bytes;
}

export type StandIn = {
  /** `--version` output. */
  version?: string;
  /** Shell for `info`; prints a 30 × 40 size by default. */
  info?: string;
  /** Shell for `run`, with `$out`, `$format` and `$cmds` set; prints one line per command and copies `out.<format>` by default. */
  run?: string;
  /** Behaviour of `mcp --headless`, served by `mcp.mjs`; `ok` by default. */
  mcp?: McpMode;
};

/**
 * `ok` answers like PhotoCraft and refuses the command `refuse.me`; `crash` exits after `initialize`; `garbage` prints
 * a line that is not JSON; `hang` never answers `command_run`; `linger` ignores the end of its input; `disk` writes 3 MB
 * into its TMPDIR at `command_run` and never answers; `format` exports JPEG bytes whatever was asked; `chatty` sends a
 * notification, a `ping` and an unknown request before it answers `initialize` with `error: null`, and logs Sanaa's
 * answers; `rpcerror` answers `command_run` with a JSON-RPC error, -32602 for `bad.params` and -32000 otherwise; `long`
 * answers `initialize` with a line over 2 MiB and `longstep` does so for `command_run`; `version=x` reports MCP version
 * x. The command `refuse.path` is refused with the path of its input folder. A `command_run` that succeeds returns its ID, read root and HOME.
 */
export type McpMode = 'ok' | 'crash' | 'garbage' | 'hang' | 'linger' | 'disk' | 'format' | 'chatty' | 'rpcerror' | 'long' | 'longstep' | `version=${string}`;

/** A newline-delimited JSON-RPC stand-in for headless MCP mode. It logs to `mcp.log` and writes its pid to `mcp.pid`. */
const mcpScript = String.raw`
import { appendFileSync, copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const dir = dirname(fileURLToPath(import.meta.url));
const [mode, ...args] = process.argv.slice(2);
const flag = name => args[args.indexOf(name) + 1];
const log = value => appendFileSync(join(dir, 'mcp.log'), JSON.stringify(value) + '\n');
writeFileSync(join(dir, 'mcp.pid'), String(process.pid));
log({ args, home: process.env.HOME, tmp: process.env.TMPDIR, path: process.env.PATH, cwd: process.cwd(), env: process.env });
const send = value => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n');
const text = (id, value, isError) => send({ id, result: { content: [{ type: 'text', text: JSON.stringify(value) }], ...(isError ? { isError: true } : {}) } });
function tool(id, name, input) {
  if (name === 'doc_open') return text(id, existsSync(join(flag('--automation-read-root'), input.path)) ? { index: 0 } : { error: 'no such file' }, !existsSync(join(flag('--automation-read-root'), input.path)));
  if (name === 'command_run' && mode === 'hang') return undefined;
  if (name === 'command_run' && mode === 'rpcerror') {
    return send({ id, error: input.id === 'bad.params' ? { code: -32602, message: 'unknown parameter bogus' } : { code: -32000, message: 'engine fault' } });
  }
  if (name === 'command_run' && input.id === 'refuse.me') return text(id, { error: 'automation command ' + input.id + ' uses ambient filesystem paths and is disabled' }, true);
  if (name === 'command_run' && input.id === 'refuse.path') return text(id, { error: 'cannot read ' + flag('--automation-read-root') + '/lut.cube' }, true);
  if (name === 'command_run' && mode === 'longstep') return text(id, { file: 'x'.repeat(2 * 1024 * 1024) });
  if (name === 'command_run' && mode === 'disk') return writeFileSync(join(process.env.TMPDIR, 'fill.bin'), Buffer.alloc(3 * 1024 * 1024));
  if (name === 'command_run') return text(id, { ran: input.id, root: flag('--automation-read-root'), home: process.env.HOME });
  if (name === 'doc_export') {
    copyFileSync(join(dir, mode === 'format' ? 'out.jpg' : 'out.' + (input.format === 'jpeg' ? 'jpg' : input.format)), join(flag('--automation-write-root'), input.path));
    return text(id, { path: input.path });
  }
  return text(id, { error: 'unknown tool' }, true);
}
createInterface({ input: process.stdin }).on('line', line => {
  const message = JSON.parse(line);
  log(message);
  if (mode === 'garbage') return process.stdout.write('this is not json\n');
  if (message.method === 'initialize' && mode === 'long') return process.stdout.write('{"jsonrpc":"2.0","id":1,"result":"' + 'x'.repeat(2 * 1024 * 1024) + '"}\n');
  if (message.method === 'initialize' && mode === 'chatty') {
    send({ method: 'notifications/message', params: { level: 'info', data: 'hello' } });
    send({ id: 'p1', method: 'ping' });
    send({ id: 'r1', method: 'roots/list' });
  }
  if (message.method === 'initialize') {
    send({ ...(mode === 'chatty' ? { error: null } : {}), id: message.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'photocraft', version: mode.startsWith('version=') ? mode.slice(8) : '0.24.6' }, capabilities: {} } });
    if (mode === 'crash') process.exit(3);
    return undefined;
  }
  if (message.method === 'tools/call') return tool(message.id, message.params.name, message.params.arguments);
  return undefined;
}).on('close', () => { if (mode === 'linger') setInterval(() => undefined, 1000); else process.exit(0); });
`;

/**
 * Write a `#!/bin/sh` stand-in for photocraft-cli. It runs with an empty `PATH`, so it uses only shell built-ins and
 * absolute tools. Each launch records its arguments in `argv.log`, its first argument in `launches.log` and its
 * `TMPDIR` in `env.log`, all beside the program; `out.png`, `out.jpg` and `out.webp` there are its default outputs.
 */
export async function writeStandIn(path: string, options: StandIn = {}) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const at = (name: string) => "'" + join(directory, name) + "'";
  const lines = [
    '#!/bin/sh',
    'dir=' + at(''),
    'printf "%s\\n" "$1" >> ' + at('launches.log'),
    'printf "%s\\n" "$TMPDIR" > ' + at('env.log'),
    'for a in "$@"; do printf "%s\\n" "$a"; done > ' + at('argv.log'),
    'case "$1" in',
    '  --version) printf "%s\\n" \'' + (options.version ?? 'photocraft-cli 0.24.6 (0000000 2026-01-01)') + '\'; exit 0;;',
    '  mcp) exec ' + "'" + process.execPath + "' " + at('mcp.mjs') + " '" + (options.mcp ?? 'ok') + '\' "$@";;',
    '  info) ' + (options.info ?? 'printf "%s\\n" \'{"width":30,"height":40,"format":"png"}\'') + '; exit $?;;',
    'esac',
    'out=""; format=""; cmds=""; prev=""',
    'for a in "$@"; do',
    '  case "$prev" in --out) out="$a";; --format) format="$a";; --cmd) cmds="$cmds $a";; esac',
    '  prev="$a"',
    'done',
    options.run ?? 'for c in $cmds; do printf \'{"command":"%s","result":null}\\n\' "$c"; done; /bin/cp "$dir/out.$format" "$out"',
    '',
  ];
  await writeFile(path, lines.join('\n'));
  await writeFile(join(directory, 'mcp.mjs'), mcpScript);
  await chmod(path, 0o755);
}

/**
 * A stand-in for `sandbox-exec` in its own temporary folder: `exec` records its arguments (NUL-separated) in
 * `launcher.log` in the data root, found from the engine path, then runs the engine; `refuse` fails like a bad profile.
 * Each launch replaces the log, so it holds the latest one.
 */
export async function launcher(kind: 'exec' | 'refuse') {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-sandbox-launcher-'));
  const path = join(directory, 'sandbox-exec');
  const body = kind === 'refuse'
    ? ['printf "%s\\n" "sandbox-exec: <input string>:1:19: unbound variable:" >&2', 'exit 65']
    : ['root=$(/usr/bin/dirname "$(/usr/bin/dirname "$3")")', 'for a in "$@"; do printf "%s\\0" "$a"; done > "$root/launcher.log"', 'shift 2', 'exec "$@"'];
  await writeFile(path, ['#!/bin/sh', ...body, ''].join('\n'));
  await chmod(path, 0o755);
  return path;
}

/**
 * `sandbox` for every launch but `--version`, which runs as it is, so a test can verify the engine and then see the
 * sandbox refuse the launch under test itself.
 */
export function pastVersion(sandbox: Sandbox): Sandbox {
  return { wrap: (launch, scope) => launch.args[0] === '--version' ? Promise.resolve(launch) : sandbox.wrap(launch, scope), refusal: error => sandbox.refusal(error) };
}

/** Wait until the process has exited, including a Linux zombie that init has yet to reap. */
export async function gone(pid: number) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try { process.kill(pid, 0); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return;
      throw error;
    }
    if (await linuxZombie(pid)) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Process ' + pid + ' is still running.');
}

/** Wait for a program to write a child's pid to `path`. */
export async function waitForPid(path: string) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const text = await readFile(path, 'utf8').catch(() => '');
    if (text) return Number(text);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('The program did not start its child.');
}

async function linuxZombie(pid: number) {
  if (process.platform !== 'linux') return false;
  const stat = await readFile('/proc/' + pid + '/stat', 'utf8').catch(() => '');
  return stat.slice(stat.lastIndexOf(')') + 2).startsWith('Z ');
}
