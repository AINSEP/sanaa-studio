import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pngBytes } from '@sanaa/photocraft/testing';

export const pdfBytes = Buffer.from('%PDF-1.7\n%%EOF\n');

export async function writeCraftFake(input: { program: string; name: string; version: string; protocolVersion?: string }) {
  const { program, name, version, protocolVersion = version } = input;
  const script = program + '.cjs';
  await mkdir(dirname(program), { recursive: true });
  await writeFile(program, '#!/bin/sh\nexec ' + quote(process.execPath) + ' ' + quote(script) + ' "$@"\n', { mode: 0o755 });
  await writeFile(script, 'const config = ' + JSON.stringify({
    name, version, protocolVersion, png: pngBytes(12, 8).toString('base64'), pdf: pdfBytes.toString('base64'),
  }) + ';\n' + fakeSource);
}

function quote(value: string) { return "'" + value.replaceAll("'", "'\\''") + "'"; }

export function fakeInstallPath(root: string, name: string, version: string) {
  return join(root, 'engines', name, version, name + '-cli');
}

const fakeSource = String.raw`
const assert = require('node:assert/strict');
const { writeFileSync, readFileSync, mkdirSync } = require('node:fs');
const { isAbsolute, join } = require('node:path');
const { createInterface } = require('node:readline');
const { name, version, protocolVersion, png, pdf } = config;
const args = process.argv.slice(2);
if (args[0] === '--version') {
  process.stdout.write(name + '-cli ' + version + '\n');
  if (name === 'pdfcraft') process.stdout.write('Source: https://github.com/storytold/pdfcraft\n');
  process.exit(0);
}
if (args[0] === 'info') {
  assert.equal(name, 'pdfcraft');
  assert.ok(args[1].includes('/work/pdf-probes/probe-'));
  assert.deepEqual(readFileSync(args[1]), Buffer.from(pdf, 'base64'));
  process.stdout.write(JSON.stringify({ pages: 2 }));
  process.exit(0);
}
if (args[0] === 'render') {
  assert.equal(name, 'pdfcraft');
  assert.ok(args[1].includes('/in/'));
  const out = args[args.indexOf('--out') + 1];
  assert.ok(out.includes('/home/'));
  writeFileSync(out, Buffer.from(png, 'base64'));
  process.stderr.write('rendered page ' + args[args.indexOf('--page') + 1] + ' at ' + args[args.indexOf('--dpi') + 1] + ' dpi');
  process.exit(0);
}
assert.equal(args[0], 'mcp');
assert.equal(process.env.PATH, '');
const light = name === 'lightcraft';
if (light) assert.deepEqual(args.slice(1), ['--headless']);
else {
  assert.equal(args[1], '--automation-read-root');
  assert.equal(args[3], '--automation-write-root');
}
let opened;
const placed = [];
const sizes = [{ width: 875, height: 1240 }, { width: 2000, height: 500 }];
function pictures(tool, params) {
  if (tool === 'doc_create' && params.from === 'images') {
    params.paths.forEach(read);
    return { doc: 21 };
  }
  if (tool === 'doc_create') {
    placed.push({ width: params.width, height: params.height, pages: params.pages });
    return { doc: 22 };
  }
  if (tool === 'page_add_image') {
    read(params.path);
    placed.push(params.rect);
  }
  if (tool === 'doc_info') return { pages: sizes };
  return {};
}
function read(path) {
  assert.ok(isAbsolute(path) && path.includes('/in/'));
  return readFileSync(path);
}
function output(path, bytes) {
  assert.ok(isAbsolute(path) && path.includes('/out/'));
  writeFileSync(path, bytes);
}
function run(command, params) {
  if (command === 'develop.set') assert.ok(params.values);
  if (command === 'photo.inspect') return { width: 8, height: 12 };
  if (command === 'file.properties') {
    assert.equal(params.doc, 17);
    return { document: { pages: 2, editable: true, encrypted: false }, pdf_version: '1.7' };
  }
  if (command === 'app.export') output(params.path, Buffer.from(png, 'base64'));
  if (command === 'page.combine') {
    assert.equal(params.paths.length, 2);
    assert.deepEqual(params.pages, ['1-2', null]);
    for (const path of params.paths) read(path);
    output(params.out, Buffer.from(pdf, 'base64'));
  }
  if (command === 'page.split' || command === 'export.image') return pages(command, params);
  if (command === 'optimize.reduce') return { written: false };
  return { command, staged: opened };
}
function pages(command, params) {
  assert.equal(params.doc, 17);
  const split = command === 'page.split';
  const folder = split ? params.out_dir : params.folder;
  mkdirSync(folder, { recursive: true });
  const files = [2, 10].map(page => {
    const path = join(folder, 'page-' + page + (split ? '.pdf' : '.png'));
    const bytes = split ? Buffer.concat([Buffer.from(pdf, 'base64'), Buffer.from('%page ' + page)]) : Buffer.from(png, 'base64');
    output(path, bytes);
    return split ? { path, first_page: page, last_page: page } : path;
  });
  return { files };
}
function reply(request) {
  if (request.method === 'initialize') return { serverInfo: { name, version: protocolVersion } };
  const { name: tool, arguments: params } = request.params;
  if (['doc_create', 'doc_info', 'doc_set_info', 'page_add_image'].includes(tool)) return pictures(tool, params);
  if (tool === 'import' || tool === 'doc_open') {
    opened = params.path ?? params.paths[0];
    read(opened);
    return light ? { imported: [17] } : { doc: 17 };
  }
  if (tool === 'doc_save') {
    assert.ok([17, 21, 22].includes(params.doc));
    const note = params.doc === 17 ? '' : JSON.stringify({ doc: params.doc, placed });
    output(params.path, Buffer.concat([Buffer.from(pdf, 'base64'), Buffer.from(note)]));
    return {};
  }
  assert.equal(tool, 'command_run');
  return run(params.id, params.params);
}
function handle(request) {
  const { id } = request;
  if (id === undefined) return;
  if (request.params?.arguments?.params?.testHold) return;
  let result = reply(request);
  if (request.method === 'tools/call') {
    const failure = request.params.arguments.params?.testFailure;
    result = failure
      ? { content: [], isError: true, structuredContent: failure }
      : { content: [{ type: 'text', text: JSON.stringify(result) }] };
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}
createInterface({ input: process.stdin }).on('line', line => handle(JSON.parse(line)));
`;
