// Runs an unpacked release archive on the system it was built for. Every check runs; any failure ends the run red.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isLgplBuildconf } from '../lgpl.mjs';
import { run } from './commands.mjs';
import { sha256 } from './source.mjs';
import { minimumMacos, targetFor } from './targets.mjs';

const [directory, target] = process.argv.slice(2);
const root = resolve(directory);
const settings = targetFor(target);
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const artifact = manifest.artifacts[target];
const binary = name => join(root, 'bin', target, name + settings.exe);
// The whole environment is passed on: Windows codecs need more of it than a build does.
const output = (name, args) => run(binary(name), args, { capture: true, timeout: 120_000, limit: 4 * 1024 * 1024, environment: process.env });
const failures = [];
const work = await mkdtemp(join(tmpdir(), 'sanaa-ffmpeg-verify-'));

try {
  for (const name of ['ffmpeg', 'ffprobe']) await check(name + ' is the pinned LGPL build', () => identity(name));
  if (settings.host.startsWith('darwin')) {
    for (const name of ['ffmpeg', 'ffprobe']) await check(name + ' runs on macOS ' + minimumMacos, () => oldestMacos(name));
  }
  await check('the WebM encoders are present and no GPL encoder is', encoders);
  await check('WebM export with VP9 and Opus', () => encode({ file: 'clip.webm', video: ['libvpx-vp9'], audio: 'libopus', codecs: ['vp9', 'opus'] }));
  if (settings.h264) {
    const software = settings.h264 === 'h264_videotoolbox' ? ['-allow_sw', '1'] : [];
    const profile = settings.h264 === 'libopenh264' ? 'High' : undefined;
    await check('MP4 export with ' + settings.h264,
      () => encode({ file: 'clip.mp4', video: [settings.h264, ...software, ...(profile ? ['-profile:v', 'high'] : [])],
        audio: 'aac', codecs: ['h264', 'aac'], profile }));
  }
} finally { await rm(work, { recursive: true, force: true }); }
if (failures.length) throw new Error('Failed checks: ' + failures.join('; '));

async function check(title, body) {
  try {
    await body();
    console.log('ok: ' + title);
  } catch (error) {
    failures.push(title);
    console.error('FAILED: ' + title + '\n' + error.message);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function identity(name) {
  expect(await sha256(binary(name)) === artifact[name], 'The executable does not match the manifest checksum.');
  const buildconf = await output(name, ['-buildconf']);
  const flags = new Set(buildconf.split(/\s+/));
  expect(isLgplBuildconf(buildconf), 'The configuration is not LGPL only.');
  expect(artifact.configure.split(/\s+/).slice(1).every(flag => flags.has(flag)), 'The configuration does not match the manifest.');
  expect((await output(name, ['-version'])).startsWith(name + ' version ' + manifest.version), 'The version does not match the manifest.');
}

async function oldestMacos(name) {
  const commands = await run('otool', ['-l', binary(name)], { capture: true, limit: 4 * 1024 * 1024, environment: process.env });
  const found = /\bminos ([\d.]+)|LC_VERSION_MIN_MACOSX\s+cmdsize \d+\s+version ([\d.]+)/.exec(commands);
  const version = found?.[1] ?? found?.[2];
  expect(version, 'The executable names no minimum macOS version.');
  expect(Number.parseFloat(version) <= Number.parseFloat(minimumMacos), 'The executable needs macOS ' + version + '.');
}

async function encoders() {
  const listing = await output('ffmpeg', ['-hide_banner', '-encoders']);
  const names = new Set(listing.split('\n').map(line => line.trim().split(/\s+/)[1]));
  const missing = ['libvpx-vp9', 'libopus', 'aac', ...(settings.h264 ? [settings.h264] : [])].filter(name => !names.has(name));
  expect(!missing.length, 'Missing encoders: ' + missing.join(', '));
  expect(!names.has('libx264') && !names.has('libx265'), 'A GPL encoder is present.');
}

async function encode({ file, video, audio, codecs, profile }) {
  const path = join(work, file);
  await output('ffmpeg', ['-hide_banner', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=30:duration=1',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1',
    '-c:v', ...video, '-pix_fmt', 'yuv420p', '-b:v', '500k', '-c:a', audio, '-shortest', path]);
  const found = await output('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', path]);
  expect(codecs.every(codec => found.split(/\s+/).includes(codec)), 'The file holds ' + found.trim() + '.');
  if (profile) {
    const actual = await output('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=profile', '-of', 'csv=p=0', path]);
    expect(actual.trim() === profile, 'Expected the ' + profile + ' profile. Found ' + actual.trim() + '.');
  }
}
