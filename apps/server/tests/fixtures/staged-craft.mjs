import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';

const [name, version, ...args] = process.argv.slice(2);
const material = name === 'materialcraft';
const materialBytes = await readFile(new URL('./material-project.mcraft', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jU6sAAAAASUVORK5CYII=', 'base64');

if (args[0] === '--version') {
  process.stdout.write(name + '-cli ' + version + (material ? ' (fake build)' : '') + '\n');
} else {
  await listen();
}

async function listen() {
  const root = process.cwd();
  const input = join(root, '..', 'in');
  const output = join(root, '..', 'out');
  const mode = material ? ['mcp'] : ['--safe-mode', 'mcp'];
  assert.deepEqual(args, [...mode, '--headless', '--automation-read-root', input, '--automation-write-root', output]);
  assert.equal(process.env.HOME, root);
  assert.equal(process.env.PATH, '');
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) continue;
    const reported = material ? version + ' (fake build)' : version;
    const result = method === 'initialize' ? { serverInfo: { name, version: reported } } : await runTool(params, { input, output });
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
  }
}

async function runTool({ name, arguments: options }, { input, output }) {
  if (name === 'command_run') return command(options, { input, output });
  if (name === 'session_inspect') return ok({ graph: 'test' });
  if (name === 'package_open') {
    assert.equal(options.path, 'source.mcraft');
    assert.deepEqual(await readFile(join(input, options.path)), materialBytes);
  }
  if (name === 'package_save') {
    assert.equal(options.path, 'result.mcraft');
    await writeFile(join(output, options.path), materialBytes);
  }
  if (name === 'outputs_export') return bakeMaps(output, options);
  return ok({ name });
}

async function bakeMaps(output, { dir, format }) {
  assert.equal(dir, 'maps');
  assert.equal(format, 'png');
  await mkdir(join(output, dir));
  const files = ['maps/wood_normal.png', 'maps/wood_baseColor.png'];
  await Promise.all(files.map(file => writeFile(join(output, file), png)));
  return ok({ files });
}

async function command({ id, params }, { input, output }) {
  if (id === 'test.wait') await wait(10_000);
  if (id === 'test.failure') {
    const { status } = params;
    return { content: [], isError: true, structuredContent: { status, code: status === 503 ? 'unavailable' : 'invalid_input', message: 'Exact fake engine refusal.' } };
  }
  if (id === 'document.open') {
    assert.equal(params.path, join(input, 'source.svg'));
    assert.match(await readFile(params.path, 'utf8'), /^<svg/);
  }
  if (id === 'document.export') {
    assert.equal(params.path, join(output, 'result.' + params.format));
    await writeFile(params.path, { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', pdf: '%PDF-1.7\n', png }[params.format]);
    return ok({ warnings: [], options: params });
  }
  return ok({ command: id, params });
}

function ok(value) { return { content: [{ type: 'text', text: JSON.stringify(value) }] }; }
