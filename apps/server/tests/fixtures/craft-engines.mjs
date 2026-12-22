import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { isAbsolute, join } from 'node:path';
import assert from 'node:assert/strict';

const [configPath, ...args] = process.argv.slice(2);
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const log = value => appendFileSync(config.log, JSON.stringify(value) + '\n');
log({ args });
if (args[0] === '--version') {
  process.stdout.write(config.engine + '-cli ' + config.version + '\n');
  process.exit(0);
}

const [mode, readFlag, input, writeFlag, output] = args;
assert.equal(mode, 'mcp');
assert.equal(readFlag, '--automation-read-root');
assert.equal(writeFlag, '--automation-write-root');
assert.equal(process.env.PATH, '');
assert.equal(process.cwd(), process.env.HOME);
const io = createInterface({ input: process.stdin, crlfDelay: Infinity });
const effects = config.engine === 'effectcraft';
let source;
let destination;
let slideSize;
for await (const line of io) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  if (method === 'initialize') {
    send({ id, result: { serverInfo: { name: config.engine, version: config.sessionVersion ?? config.version } } });
    continue;
  }
  assert.equal(method, 'tools/call');
  assert.equal(params.name, effects ? 'command_run' : 'run_command');
  const command = params.arguments[effects ? 'id' : 'command'];
  const parameters = params.arguments.params;
  log({ command, params: parameters });
  if (command !== 'test.wait') send({ id, ...reply(command, parameters) });
}

function send(payload) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...payload }) + '\n'); }
function ok(data) { return { result: { content: [{ type: 'text', text: JSON.stringify(data) }] } }; }

function failure(command) {
  const status = command === 'test.busy' ? 503 : 422;
  const failure = { status, code: status === 503 ? 'unavailable' : 'invalid_input', message: config.engine + ' reports ' + status + '.' };
  if (status === 503) return { result: { isError: true, content: [], structuredContent: failure } };
  return { error: { code: -32602, message: 'Engine wrapper message', data: failure } };
}

function checkedFile(path, root) {
  assert.ok(isAbsolute(path) && path.startsWith(join(root, 'source.')) === (root === input) && path.startsWith(root + '/'));
  return path;
}

function edit(command, params) {
  switch (command) {
    case 'file.import':
      source = checkedFile(params.paths[0], input);
      assert.equal(params.newComp, true);
      return { items: [1], errors: [] };
    case 'file.open':
      source = checkedFile(params.path, input);
      return { opened: true };
    case 'renderQueue.add':
      destination = checkedFile(params.output, output);
      return { queued: 1 };
    case 'renderQueue.render':
      assert.equal(params.wait, true);
      writeFileSync(destination, Buffer.from('000000186674797069736f6d456469746564', 'hex'));
      return { rendered: 1, failed: 0 };
    case 'file.saveAs':
      copyFileSync(source, checkedFile(params.path, output));
      return { saved: true };
    case 'file.export':
      assert.equal(params.format, 'pdf');
      writeFileSync(checkedFile(params.path, output), '%PDF-1.7\n');
      return { exported: true };
    case 'insert.picture':
      assert.ok(params.path.startsWith(input + '/picture.'));
      slideSize = [960, 540];
      return { id: 9 };
    case 'slide.inspect':
      return { shapes: [
        { id: 3, placeholder: 'title', text: 'Next steps', box: [60, 29, 840, 104] },
        { id: 9, box: [308.53, 27, 342.94, 486] },
      ] };
    default:
      return {};
  }
}

function reply(command, params) {
  if (command === 'test.busy' || command === 'test.invalid') return failure(command);
  if (command === 'effect.list') return ok([{ id: 'ec.blur.gaussian', name: 'Gaussian Blur' }]);
  if (command === 'document.inspect') return ok({ slides: [{ title: 'First slide' }], slideSize });
  return ok(edit(command, params));
}
