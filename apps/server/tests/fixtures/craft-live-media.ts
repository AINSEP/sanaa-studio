import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { z } from 'zod';
import { zipArchive } from '../../../../development/test-support/zip.js';
import { proveBlurSettings, proveSlidePosition, proveTextRecipe, type Studio } from './craft-live-proofs.js';

export type CraftCase = {
  engine: string;
  tool: string;
  source?: string;
  mime: string;
  input: Readonly<Record<string, unknown>>;
  /** Checks behavior that only the real engine can show, on the same installation. */
  proof?(studio: Studio): Promise<void>;
};

const png = 'image/png';
const pdf = 'application/pdf';
const project = 'application/x-craft-project';
export const craftCases: readonly CraftCase[] = [
  { engine: 'anicraft', tool: 'anim.export', source: 'shape.anicraft', mime: png, input: { format: 'png', frame: 0 } },
  { engine: 'anicraft', tool: 'anim.create', mime: project, input: { width: 64, height: 64, fps: 12,
    steps: [{ command: 'layer.new', params: { name: 'Sample Layer' } }] } },
  { engine: 'deckcraft', tool: 'deck.export', source: 'slides.deckcraft', mime: pdf, input: { format: 'pdf' },
    proof: proveSlidePosition },
  { engine: 'designcraft', tool: 'design.export', source: 'page.idml', mime: pdf, input: { format: 'pdf' },
    proof: proveTextRecipe },
  { engine: 'designcraft', tool: 'design.create', mime: project, input: { preset: 'A4',
    steps: [{ command: 'frame.create', params: { rect: [36, 36, 300, 100], content: 'text', text: 'Heading' } }] } },
  { engine: 'effectcraft', tool: 'effect.export', source: 'pattern.mp4', mime: 'video/mp4', input: { format: 'h264' },
    proof: proveBlurSettings },
  { engine: 'figcraft', tool: 'fig.export', source: 'vectors.figcraft', mime: png, input: { format: 'png' } },
  { engine: 'filmcraft', tool: 'film.trim', source: 'pattern.mp4', mime: 'video/mp4',
    input: { startSeconds: 0, endSeconds: 0.5, format: 'h264' } },
  { engine: 'lightcraft', tool: 'light.apply', source: 'pattern.png', mime: png, input: { values: { 'light.exposure': 1 } } },
  { engine: 'materialcraft', tool: 'material.generate', mime: project, input: { template: 'atomics', size: 32, height: 32 } },
  { engine: 'pdfcraft', tool: 'pdf.export', source: 'page.pdf', mime: png, input: { format: 'png', pages: [1], dpi: 36 } },
  { engine: 'photocraft', tool: 'photo.resize', source: 'pattern.png', mime: png, input: { width: 16, height: 16 } },
  { engine: 'soundcraft', tool: 'sound.export', source: 'tone.wav', mime: 'audio/wav', input: { format: 'wav', end: { seconds: 0.5 } } },
  { engine: 'texturecraft', tool: 'texture.generate', mime: project, input: { mesh: 'plane', resolution: 128 } },
  { engine: 'vectorcraft', tool: 'vector.export', source: 'shape.svg', mime: png, input: { format: 'png', scale: 1 } },
];

const nativeFixtures = new Map([
  ['shape.anicraft', {
    path: 'anicraft/v0.3.0/crates/engine/tests/fixtures/armature-v3-shape.anicraft',
    sha: 'fa8db7d2700106ddc33d730a42b7756b80fafe6a220d5a03cc56f66ee3341f4e',
  }],
  ['vectors.figcraft', {
    path: 'figcraft/v0.20.0/examples/glass-and-vectors.figcraft',
    sha: 'f372add6326da3fc55b6c57df091d489e60ac81c1ba0fee026c70f075111df7c',
  }],
  ['slides.deckcraft', {
    path: 'deckcraft/v0.20.0/crates/format/tests/golden/deck.deckcraft',
    sha: 'b78f7728d751f15c755f2b01c7f122536e4332f2dfbe505ebb0800fb99439d81',
  }],
]);

const run = promisify(execFile);
const options = { encoding: 'buffer', timeout: 30_000, maxBuffer: 8 * 1024 * 1024 } as const;

async function nativeSource({ path, sha }: { path: string; sha: string }) {
  const url = 'https://raw.githubusercontent.com/storytold/' + path;
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  assert.equal(response.status, 200, url);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, url);
  return bytes;
}

// The bundled LGPL build can encode native Vorbis on Linux.
const videoCodec = 'VIDEO_CODEC';
const generated = new Map([
  ['pattern.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=64x64:rate=24', '-t', '1', '-c:v', videoCodec]],
  ['tone.wav', ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '1']],
  ['rag.ogg', ['-f', 'lavfi', '-i', 'sine=frequency=523:sample_rate=48000', '-t', '1', '-c:a', 'vorbis', '-strict', 'experimental', '-ac', '2']],
  ['clip.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=64x64:rate=24', '-f', 'lavfi', '-i',
    'sine=frequency=330:sample_rate=48000', '-t', '1', '-c:v', videoCodec, '-c:a', 'aac']],
]);

// Engines decode the clips themselves and EffectCraft needs H.264. A build with no H.264 encoder falls back to MPEG-4.
async function encoderArgs(args: string[]) {
  if (!args.includes(videoCodec)) return args;
  const { stdout } = await run('ffmpeg', ['-hide_banner', '-encoders'], options);
  const found = ['libx264', 'libopenh264'].find((name) => stdout.toString().includes(` ${name} `));
  return args.map((arg) => (arg === videoCodec ? found ?? 'mpeg4' : arg));
}

// Preserve the RGB test pattern on FFmpeg builds compiled without the PNG encoder.
async function patternPng() {
  const { stdout } = await run('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=32x32:rate=1',
    '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], options);
  return sharp(stdout, { raw: { width: 32, height: 32, channels: 3 } }).png().toBuffer();
}

export async function createSource({ source }: CraftCase, root: string) {
  if (source === undefined) return undefined;
  if (source === 'pattern.png') return patternPng();
  const native = nativeFixtures.get(source);
  if (native) return nativeSource(native);
  const args = generated.get(source);
  if (args) {
    const path = join(root, source);
    await run('ffmpeg', ['-nostdin', '-v', 'error', ...await encoderArgs(args), path], options);
    return readFile(path);
  }
  if (source === 'page.pdf') return onePagePdf();
  if (source === 'page.idml') return onePageIdml();
  assert.equal(source, 'shape.svg');
  return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect x="4" y="4" width="24" height="24" fill="red"/></svg>');
}

function onePagePdf() {
  const stream = '1 0 0 rg 8 8 48 48 re f\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 64 64] /Resources << >> /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
  ];
  let body = '%PDF-1.4\n';
  const xref = objects.map((object, index) => {
    const offset = String(body.length).padStart(10, '0');
    body += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset + ' 00000 n \n';
  });
  return Buffer.from(body + 'xref\n0 5\n0000000000 65535 f \n' + xref.join('')
    + 'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' + body.length + '\n%%EOF\n');
}

function onePageIdml() {
  const ns = 'xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging"';
  return zipArchive([
    { name: 'mimetype', data: 'application/vnd.adobe.indesign-idml-package' },
    { name: 'designmap.xml', data: '<Document ' + ns + ' DOMVersion="8.0" Self="doc">'
      + '<idPkg:Spread src="Spreads/Spread_u1.xml"/></Document>' },
    { name: 'Spreads/Spread_u1.xml', data: '<idPkg:Spread ' + ns + ' DOMVersion="8.0">'
      + '<Spread Self="u1" PageCount="1"><Page Self="u2" Name="1" GeometricBounds="0 0 64 64"'
      + ' ItemTransform="1 0 0 1 0 0"/></Spread></idPkg:Spread>' },
  ]);
}

type Output = { path: string; bytes: Buffer };
const streams = z.object({
  streams: z.array(z.object({ codec_type: z.string(), codec_name: z.string(), nb_read_frames: z.coerce.number().positive() })).min(1),
});

async function checkMedia({ mime, engine }: CraftCase, path: string) {
  const selector = mime.startsWith('audio/') ? 'a:0' : 'v:0';
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', selector,
    '-count_frames', '-show_streams', '-show_format', '-of', 'json', path], options);
  const data: unknown = JSON.parse(stdout.toString());
  const [stream] = streams.parse(data).streams;
  assert.equal(stream?.codec_type, selector === 'a:0' ? 'audio' : 'video');
  if (mime === png) assert.equal(stream?.codec_name, 'png');
  if (engine === 'photocraft') {
    const photo = z.object({ streams: z.array(z.object({ width: z.literal(16), height: z.literal(16) })).length(1) });
    photo.parse(data);
  }
}

const projectData = z.record(z.string(), z.unknown()).refine(value => Object.keys(value).length > 0);

async function checkProject(engine: string, path: string) {
  // An AniCraft document is JSON; DesignCraft's is a zip that names its own type.
  if (engine === 'anicraft') return z.looseObject({ format: z.literal('anicraft') }).parse(JSON.parse(await readFile(path, 'utf8')));
  await run('unzip', ['-t', path], options);
  if (engine === 'designcraft') {
    const { stdout } = await run('unzip', ['-p', path, 'mimetype'], options);
    return assert.equal(stdout.toString(), 'application/vnd.designcraft+zip');
  }
  const member = engine === 'materialcraft' ? 'package.sbs' : 'project.json';
  const { stdout } = await run('unzip', ['-p', path, member], options);
  if (member === 'package.sbs') assert.match(stdout.toString(), /<package[\s>][\s\S]*<formatVersion\s/);
  else projectData.parse(JSON.parse(stdout.toString()));
}

/** A complete PDF with at least one page. A page object may sit in a compressed object stream. */
export function checkPdf(bytes: Buffer) {
  const text = bytes.toString('latin1');
  assert.match(text, /^%PDF-\d\.\d[\s\S]+startxref[\s\S]+%%EOF\s*$/);
  const page = /\/Type\s*\/Page\b/;
  assert.ok(page.test(text) || objectStreams(bytes, text).some(body => page.test(body)), 'The PDF has no page object.');
}

function objectStreams(bytes: Buffer, text: string) {
  return [...text.matchAll(/>>\s*stream\r?\n/g)].flatMap(match => {
    const dictionary = text.slice(text.lastIndexOf(' obj', match.index), match.index);
    if (!/\/Type\s*\/ObjStm\b/.test(dictionary)) return [];
    const start = match.index + match[0].length;
    const data = bytes.subarray(start, text.indexOf('endstream', start));
    return [(/\/FlateDecode\b/.test(dictionary) ? inflateSync(data) : data).toString('latin1')];
  });
}

export async function checkOutput(entry: CraftCase, { path, bytes }: Output) {
  if (entry.mime === project) return checkProject(entry.engine, path);
  if (entry.mime === pdf) return checkPdf(bytes);
  if (entry.mime === png) assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return checkMedia(entry, path);
}
