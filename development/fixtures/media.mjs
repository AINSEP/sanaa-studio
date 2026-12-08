import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pinnedRoot = new URL('../../packages/ffmpeg/', import.meta.url);
const target = process.platform + '-' + process.arch;
function bundlePath(name) {
  const file = new URL(`bin/${target}/${name}${process.platform === 'win32' ? '.exe' : ''}`, pinnedRoot);
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', pinnedRoot), 'utf8'));
  const pkg = JSON.parse(readFileSync(new URL('package.json', pinnedRoot), 'utf8'));
  if (!manifest.artifacts[target] || manifest.license !== 'LGPL' || manifest.version !== pkg.ffmpeg.version) {
    throw new Error('No pinned LGPL FFmpeg bundle for ' + target + '. No download was attempted.');
  }
  return { file, expected: manifest.artifacts[target][name] };
}

export async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function bundledTool(name) {
  const { file, expected } = bundlePath(name);
  if (await sha256(file) !== expected) throw new Error('Checksum mismatch for ' + name);
  return fileURLToPath(file);
}

export function run(command, args, input) {
  return execFileSync(command, args, { input, timeout: 180_000, maxBuffer: 64 * 1024 * 1024 });
}

export function mediaWriter(ffmpeg, root) {
  const encode = (args, input) => run(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-filter_threads', '2', '-fflags', '+bitexact', ...args], input);
  const output = name => join(root, basename(name));
  return { encode, output };
}

export function probeMedia(ffprobe, path) {
  const value = JSON.parse(run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path]));
  return { video: value.streams.find(row => row.codec_type === 'video'),
    audio: value.streams.find(row => row.codec_type === 'audio'), durationMs: Math.round(Number(value.format.duration) * 1000) };
}
