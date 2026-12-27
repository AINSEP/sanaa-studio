import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';

async function program({ name, version, log, args }) {
  appendFileSync(log, JSON.stringify({ args, cwd: process.cwd(), home: process.env.HOME, path: process.env.PATH }) + '\n');
  if (args[0] === '--version') {
    process.stdout.write(name + '-cli ' + version + ' (fake build)\n');
    return;
  }
  const input = flagValue(args, name === 'soundcraft' ? '--automation-read-root' : '--read-root');
  const output = flagValue(args, name === 'soundcraft' ? '--automation-write-root' : '--write-root');
  const folders = { input, output };
  assert.equal(dirname(input), dirname(output));
  assert.equal(process.cwd(), join(dirname(input), 'home'));
  assert.equal(process.env.PATH, '');
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) continue;
    assert.ok(['initialize', 'tools/call'].includes(method));
    const result = method === 'initialize' ? { serverInfo: { name, version } } : respond(params, folders, log);
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
  }
}

function flagValue(args, flag) {
  assert.ok(args.includes(flag), flag);
  return args[args.indexOf(flag) + 1];
}

const wav = Buffer.from('UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQQAAAAAAAAA', 'base64');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l3sAAAAASUVORK5CYII=', 'base64');
const project = Buffer.from('504b0304140000000000000021000000000000000000000000000c00000070726f6a6563742e6a736f6e', 'hex');
/** What the engine reports after importing one mono sound. */
const monoSession = { main_format: 'Stereo', busses: [], sources: [{ channels: 1 }], tracks: [{ id: 7, kind: 'audio',
  format: 'Mono', output: 'Main', pan: [0], surround: null, sends: [], inserts: [], automation: [] }] };
const toolContent = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const commandFor = ({ name, arguments: args }) => name === 'execute' ? args.command : name === 'command_run' ? args.id : name;

function respond(params, folders, log) {
  const operation = commandFor(params);
  const { arguments: args } = params;
  appendFileSync(log, JSON.stringify({ operation, args }) + '\n');
  const status = args.params?.fakeStatus;
  if (status) return errorReply(status);
  const refused = workspaceRefusal({ operation, args, output: folders.output });
  if (refused) return refused;
  if (operation === 'edit.trim_clip' && args.params.start === 42) return toolText('Clip trim data is unavailable.');
  return toolContent(action(operation, args, folders));
}

const toolText = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });

function workspaceRefusal({ operation, args, output }) {
  const target = operation === 'project_save' ? args.path : operation === 'textures_export' ? args.dir : undefined;
  if (!target || !isAbsolute(target)) return;
  assert.equal(dirname(target), output);
  return toolText('path rejected (absolute): ' + target, true);
}

function errorReply(status) {
  const code = status === 503 ? 'unavailable' : 'invalid_input';
  return { isError: true, content: [{ type: 'text', text: 'Fallback error' }],
    structuredContent: { status, code, message: 'Fake engine said ' + status + '.' } };
}

function action(operation, args, { input, output }) {
  switch (operation) {
    case 'file.import_audio':
      assert.equal(dirname(args.params.path), input);
      assert.deepEqual(readdirSync(input), [basename(args.params.path)]);
      assert.deepEqual(readFileSync(args.params.path), wav);
      return { imported: [{ track: 7, clip: 13 }] };
    case 'project_open':
      assert.equal(args.path, 'source.tcraft');
      assert.deepEqual(readFileSync(join(input, args.path)), project);
      return {};
    case 'file.bounce_mix':
      assert.equal(dirname(args.params.path), output);
      writeFileSync(args.params.path, wav);
      return {};
    case 'session.inspect':
      return args.params.detail === 'summary' ? monoSession : { operation };
    case 'edit.trim_clip':
      return { start: 100, end: 4800 };
    case 'project_save':
      writeFileSync(join(output, args.path), project);
      return {};
    case 'textures_export':
      return rasterMaps(output, args);
    default:
      assert.ok(existsSync(input));
      return { operation };
  }
}

function rasterMaps(output, args) {
  assert.equal(args.format, 'png');
  const directory = join(output, args.dir);
  mkdirSync(directory);
  const files = ['panel-color.png', 'panel-normal.png'];
  for (const file of files) writeFileSync(join(directory, file), png);
  return { files, warnings: [] };
}
const [mode, ...args] = process.argv.slice(2);
if (mode === 'sandbox') {
  const [log, flag, profile, program, ...commandArgs] = args;
  assert.equal(flag, '-p');
  appendFileSync(log, JSON.stringify({ profile, program, args: commandArgs }) + '\n');
  const { spawnSync } = await import('node:child_process');
  const child = spawnSync(program, commandArgs, { stdio: 'inherit' });
  process.exitCode = child.status ?? 1;
} else {
  await program({ name: mode, version: args[0], log: args[1], args: args.slice(2) });
}
