import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bundledTool, mediaWriter, probeMedia, sha256 } from './media.mjs';
import { binaryWebp, png } from './image.mjs';
import { keptFixtures, withKept } from './keep.mjs';
import { lines, makeSpeech } from './speech.mjs';
import { writeSamples } from './samples.mjs';

const root = join(import.meta.dirname, '../../test-fixtures');
const images = [
  ['square-pattern.png', 1080, 1080, 'testsrc2'],
  ['wide-hd-bars.jpg', 1920, 1080, 'smptehdbars'],
  ['tall-fractal.jpg', 1080, 1920, 'mandelbrot'],
  ['gradient-poster.png', 1080, 1350, 'gradients'],
  ['tiny-contrast.webp', 64, 64, 'testsrc2'],
  ['large-landscape.jpg', 4000, 3000, 'testsrc2'],
  ['alpha-mark.png', 640, 512, 'color=c=0xff8a41@0.0', true],
  ['swatch-coast.jpg', 800, 600, 'color=c=0x116c75'],
  ['wide-fractal.png', 1440, 810, 'mandelbrot'],
  ['gradient-tile.png', 768, 768, 'gradients'],
];

function source(filter, size, rate) {
  const options = filter === 'gradients' ? ':c0=0x172033:c1=0xe97c56:seed=19:x0=0:y0=0:x1=720:y1=720:speed=0' : '';
  const sizeKey = filter === 'mandelbrot' ? 'size' : 's';
  const separator = filter.includes('=') ? ':' : '=';
  return filter + separator + sizeKey + '=' + size + ':r=' + rate + options;
}

async function makeImage(media, [name, width, height, filter, alpha]) {
  const pixels = { width, height };
  const input = ['-f', 'lavfi', '-i', source(filter, width + 'x' + height, 24) + (alpha ? ',format=rgba' : '')];
  const frame = [...input, '-frames:v', '1', '-threads', '2'];
  if (name.endsWith('.jpg')) media.encode([...frame, '-flags:v', '+bitexact', '-q:v', '3', '-c:v', 'mjpeg', media.output(name)]);
  else {
    const isWebp = name.endsWith('.webp');
    const mask = alpha ? ['-vf', "geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-W/2,Y-H/2),180),255,0)'"] : [];
    const bytes = media.encode([...frame, ...mask, '-pix_fmt', isWebp ? 'gray' : 'rgba', '-f', 'rawvideo', '-']);
    await writeFile(media.output(name), isWebp ? binaryWebp(bytes, pixels) : png(bytes, pixels));
  }
  return { name, kind: 'image', ...pixels, hasAudio: false, hasAlpha: Boolean(alpha) };
}

function makeVideo(media, { name, width, height, durationMs, filter, audio = [], ...facts }) {
  const builtin = process.platform === 'darwin' ? ['-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-b:v', '3500k', '-bf', '0'] :
    ['-c:v', 'mpeg4', '-b:v', '3500k'];
  media.encode(['-f', 'lavfi', '-i', source(filter, width + 'x' + height, 24), ...audio,
    '-map', '0:v:0', ...(audio.length ? ['-map', '1:a:0', '-c:a', 'aac', '-b:a', '96k', '-flags:a', '+bitexact'] : ['-an']),
    '-t', String(durationMs / 1000), ...builtin, '-map_metadata', '-1', '-threads', '2', '-g', '24', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-fflags', '+bitexact', media.output(name)]);
  return { name, kind: 'video', width, height, durationMs, durationToleranceMs: 75, hasAudio: Boolean(audio.length), ...facts };
}

function makeVideos(media, speech) {
  return [
    makeVideo(media, { name: 'tone-gap.mp4', width: 1920, height: 1080, durationMs: 12000, filter: 'testsrc2',
      audio: ['-f', 'lavfi', '-i', "aevalsrc='if(lt(t,3)+gte(t,5),0.38*sin(2*PI*440*t),0)':s=48000:d=12"],
      silence: { toleranceMs: 90, ranges: [{ startMs: 3000, endMs: 5000 }] } }),
    makeVideo(media, { name: 'portrait-fractal.mp4', width: 720, height: 1280, durationMs: 11000, filter: 'mandelbrot',
      silence: { state: 'no-audio', ranges: [] } }),
    makeVideo(media, { name: 'speech-bars.mp4', width: 1280, height: 720, durationMs: speech?.full ?? 14000, filter: 'smptehdbars',
      audio: speech ? ['-i', media.output('speech.wav')] : [], spokenSentences: speech ? lines : [],
      silence: speech ? { toleranceMs: 220, ranges: speech.ranges } : { state: 'no-audio', ranges: [] } }),
  ];
}

function waveFacts(name, { durationMs, spokenSentences, silence }) {
  return { name, kind: 'audio', durationMs, durationToleranceMs: 0, hasAudio: true, sampleRate: 16000, channels: 1,
    codec: 'pcm_s16le', spokenSentences, ...(silence ? { silence } : {}) };
}

async function inspect(output, ffprobe, name) {
  const path = output(name);
  if (!name.endsWith('.png')) return probeMedia(ffprobe, path);
  // This FFmpeg also lacks the zlib-backed PNG decoder. The fixed IHDR contains the dimensions.
  const file = await readFile(path);
  if (file.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Invalid PNG: ' + name);
  return { video: { width: file.readUInt32BE(16), height: file.readUInt32BE(20) } };
}

function validateDimensions(fact, video) {
  if (fact.width && (video?.width !== fact.width || video?.height !== fact.height)) throw new Error('Wrong dimensions: ' + fact.name);
}

function validate(fact, probe) {
  validateDimensions(fact, probe.video);
  if (fact.hasAudio !== Boolean(probe.audio)) throw new Error('Wrong audio presence: ' + fact.name);
  if (fact.durationMs && Math.abs(probe.durationMs - fact.durationMs) > fact.durationToleranceMs) throw new Error('Wrong duration: ' + fact.name);
  if (fact.codec) validateWave(fact, probe.audio);
}

function validateWave(fact, audio) {
  if (!audio || audio.codec_name !== fact.codec || audio.channels !== fact.channels ||
      Number(audio.sample_rate) !== fact.sampleRate) throw new Error('Wrong WAV header: ' + fact.name);
}

async function generate(media, ffprobe) {
  const stills = [];
  for (const spec of images) stills.push(await makeImage(media, spec));
  const speech = process.platform === 'darwin' ? makeSpeech(media, ffprobe) : undefined;
  const videos = makeVideos(media, speech);
  const waves = speech ? [
    waveFacts('dock-mic.wav', { durationMs: speech.mic, spokenSentences: speech.short }),
    waveFacts('speech.wav', { durationMs: speech.full, spokenSentences: lines, silence: { toleranceMs: 220, ranges: speech.ranges } }),
  ] : [];
  for (const item of [...stills, ...videos, ...waves]) validate(item, await inspect(media.output, ffprobe, item.name));
  const files = [...stills, ...videos, ...waves, ...writeSamples(media.output)];
  for (const item of files) item.sha256 = await sha256(media.output(item.name));
  return { version: 1, files, skipped: speech ? [] : ['macOS say unavailable on this platform. Speech bars are silent and WAVs were skipped.'] };
}

const [ffmpeg, ffprobe] = await Promise.all([bundledTool('ffmpeg'), bundledTool('ffprobe')]);
await mkdir(root, { recursive: true });
const stage = await mkdtemp(join(root, '.generate-'));
try {
  const kept = await keptFixtures(root);
  const manifest = withKept(await generate(mediaWriter(ffmpeg, stage), ffprobe), kept);
  await writeFile(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const made = manifest.files.filter(file => !kept.includes(file));
  for (const file of [...made, { name: 'manifest.json' }]) await rename(join(stage, file.name), join(root, file.name));
  console.log('Generated ' + made.length + ' fixtures in ' + root);
  if (kept.length) console.log('Kept ' + kept.length + ' files made on macOS.');
  for (const skip of manifest.skipped) console.log(skip);
} finally {
  await rm(stage, { recursive: true, force: true });
}
