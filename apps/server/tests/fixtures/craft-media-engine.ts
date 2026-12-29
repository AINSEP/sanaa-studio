import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pngBytes } from '@sanaa/photocraft/testing';
import sharp from 'sharp';

export type FakeCraft = { id: string; version: string; executable: string; log: string };
export const animation = '{"format":"anicraft","version":3,"document":{}}';
export const video = Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex');
const mov = Buffer.from('0000001466747970717420200000000071742020', 'hex');
export const cleanGif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const comment = Buffer.from('private location');
const gif = Buffer.concat([cleanGif.subarray(0, -1), Buffer.from([0x21, 0xfe, comment.length]), comment, Buffer.from([0]), cleanGif.subarray(-1)]).toString('base64');

/** A JSON-RPC stand-in that records the real adapter's process flags, command order and staged paths. */
export async function writeFakeCraft(input: FakeCraft) {
  const frame = pngBytes(12, 8);
  const fixtures = { mp4: video.toString('base64'), mov: mov.toString('base64'), gif, png: frame.toString('base64'),
    webm: Buffer.from('1a45dfa3', 'hex').toString('base64'),
    webp: (await sharp(frame).webp().toBuffer()).toString('base64'), anicraft: Buffer.from(animation).toString('base64') };
  const script = [
    '#!' + process.execPath,
    'const fs = require("node:fs");',
    'const readline = require("node:readline");',
    'const { extname, basename, dirname, isAbsolute } = require("node:path");',
    'const setup = ' + JSON.stringify(input) + ';',
    'const fixtures = ' + JSON.stringify(fixtures) + ';',
    'const log = entry => fs.appendFileSync(setup.log, JSON.stringify(entry) + "\\n");',
    'const args = process.argv.slice(2);',
    'log({ args, cwd: process.cwd(), path: process.env.PATH, home: process.env.HOME, ffmpeg: process.env.ANICRAFT_FFMPEG });',
    'if (args[0] === "--version") { console.log(setup.id + "-cli " + setup.version); process.exit(0); }',
    'const send = response => console.log(JSON.stringify({ jsonrpc: "2.0", ...response }));',
    'const reply = (id, result) => send({ id, result });',
    ...fakeRequests(),
  ].join('\n');
  await mkdir(dirname(input.executable), { recursive: true });
  await writeFile(input.executable, script, { mode: 0o755 });
}

function fakeRequests() {
  return [
    'readline.createInterface({ input: process.stdin }).on("line", line => {',
    '  const request = JSON.parse(line);',
    '  if (request.method === "initialize") return reply(request.id, { serverInfo: { name: setup.id, version: setup.version } });',
    '  if (!request.id) return;',
    '  const { name, arguments: cmd } = request.params;',
    '  const id = cmd.id ?? cmd.command;',
    '  log({ tool: name, id, params: cmd.params });',
    '  const typed = /^test\\.status_(422|503)$/.exec(id);',
    '  if (typed) return send({ id: request.id, error: { code: -32000, message: "wrapper", data: { code: "busy", message: "Typed failure " + typed[1], status: Number(typed[1]) } } });',
    '  const { path, paths } = cmd.params;',
    '  let output = { name: path ?? "Fake document" };',
    '  if (id === "file.import") output = { errors: [], items: paths.map((_, index) => index + 1), sequences: [9] };',
    '  if (id === "file.import" && extname(paths[0]) === ".otio") log({ project: fs.readFileSync(paths[0], "utf8") });',
    '  if (id === "file.open" && extname(path) === ".fcproj") output = { missingMedia: 0 };',
    '  if (id === "sequence.inspect") output = { duration: 254016000000 };',
    '  if (id === "file.open" && extname(path) === ".anicraft") log({ opened: fs.readFileSync(path, "utf8") });',
    '  if (id === "file.exportMedia" || id.startsWith("file.export_") || id === "file.save_as") {',
    '    if (!isAbsolute(path) || basename(dirname(path)) !== "out") throw Error("Expected an absolute staging output path");',
    '    const extension = extname(path).slice(1);',
    '    if (!fixtures[extension]) throw Error("Unexpected format " + basename(path));',
    '    fs.writeFileSync(path, Buffer.from(fixtures[extension], "base64"));',
    '  }',
    '  reply(request.id, { content: [{ type: "text", text: JSON.stringify(output) }] });',
    '});',
  ];
}
