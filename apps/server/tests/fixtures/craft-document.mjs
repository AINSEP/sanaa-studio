import assert from 'node:assert/strict';
import { copyFileSync, linkSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const [engine, version, mode, ...args] = process.argv.slice(2);
const option = name => args[args.indexOf(name) + 1];
const readRoot = option('--automation-read-root');
const writeRoot = option('--automation-write-root');
const fig = engine === 'figcraft';
const failureMessage = 'The fake engine refused the document.';
let source;
let details = '';
const inspectCommands = new Set(['inspect.designContext', 'document.inspect']);
const exportCommands = new Set(['file.export', 'file.exportPdf']);

if (mode === '--version') {
  process.stdout.write(engine + '-cli ' + version + '\n');
} else if (mode === 'convert') {
  assert.ok(fig);
  assert.equal(dirname(args[0]), readRoot);
  assert.equal(dirname(args[1]), writeRoot);
  if (extname(args[1]) === '.fig') assert.ok(args.includes('--strict'));
  save(args[1]);
} else {
  assert.equal(mode, 'mcp');
  assert.equal(args.includes('--headless'), fig);
  const lines = createInterface({ input: process.stdin });
  for await (const line of lines) answer(JSON.parse(line));
}

function answer({ id, method, params }) {
  if (method === 'initialize') return reply(id, { serverInfo: { name: engine, version } });
  if (method === 'notifications/initialized') return;
  assert.equal(method, 'tools/call');
  assert.equal(params.name, fig ? 'run_command' : 'execute');
  const { command, params: options } = params.arguments;
  if (command === 'file.new') source = 'a new document';
  const failure = command === 'file.open' ? open(options.path) : undefined;
  if (failure) return reply(id, { isError: true, content: [], structuredContent: failure });
  replyCommand({ id, command, options });
}

function replyCommand({ id, command, options }) {
  if (exportCommands.has(command) && details.includes('hold export')) return;
  const text = inspectCommands.has(command) && details.includes('plain refusal')
    ? 'Choose a page to inspect.' : JSON.stringify(commandResult(command, options));
  reply(id, { content: [{ type: 'text', text }] });
}

function open(path) {
  assert.equal(dirname(path), readRoot);
  assert.match(basename(path), /^source\./u);
  source = path;
  details = readFileSync(path).toString();
  if (details.includes('fail503')) return { code: 'unavailable', message: failureMessage, status: 503 };
  if (details.includes('fail422')) return { code: 'invalid_input', message: failureMessage, status: 422 };
}

function commandResult(command, options) {
  assert.ok(source);
  if (command === 'file.idmlLosses') return { editorialNotes: 2, endnotes: 1 };
  if (inspectCommands.has(command)) return { document: source, ...options };
  if (command === 'file.exportBatch' && !options.dryRun) return batch(options.dir);
  if (['file.export', 'file.exportPdf', 'file.saveAs'].includes(command)) write(command, options);
  return { command, ...options };
}

function write(command, options) {
  if (command === 'file.export') assert.equal(options.format, extname(options.path).slice(1));
  if (command === 'file.exportPdf') assert.equal(options.format, undefined);
  if (extname(options.path) === '.idml') assert.equal(options.allowLoss, true);
  save(options.path);
}

function save(path) {
  assert.equal(dirname(path), writeRoot);
  const sample = join(dirname(fileURLToPath(import.meta.url)), 'sample' + extname(path));
  if (details.includes('hardlink')) linkSync(sample, path);
  else copyFileSync(sample, path);
}

// A file at the top, one in a version folder, and one at the top whose name is what Studio shows for the folder's file.
// Every batch writes the same names. The engine makes its own folders.
function batch(dir) {
  assert.equal(dirname(dir), writeRoot);
  const files = [join(dir, 'Cover.png'), join(dir, 'Proof', 'Cover.pdf'), join(dir, 'Proof - Cover.pdf')];
  mkdirSync(join(dir, 'Proof'), { recursive: true });
  for (const path of files) copyFileSync(join(dirname(fileURLToPath(import.meta.url)), 'sample' + extname(path)), path);
  return { files: files.map(path => ({ path })) };
}

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}
