import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { access, lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Refusal } from '@sanaa/contracts';
import { openh264, openh264Flags } from '@sanaa/ffmpeg/openh264';
import { isLgplBuildconf } from '@sanaa/ffmpeg/lgpl';
import { z } from 'zod';
import type { RunProcess } from './process.js';

const sha = z.string().regex(/^[a-f0-9]{64}$/);
const release = z.string().regex(/^\d+\.\d+(?:\.\d+)?$/);
const artifact = z.object({ ffmpeg: sha, ffprobe: sha, configure: z.string().startsWith('./configure ').max(8192),
  optionalOpenH264: z.boolean().optional() });
export const distribution = z.object({
  version: release, license: z.literal('LGPL'),
  artifacts: z.record(z.string().regex(/^(?:darwin|win32|linux)-(?:x64|arm64)$/), artifact),
});
const descriptor = z.object({ ffmpeg: z.object({ version: release }) });
export const binaryNames = ['ffmpeg', 'ffprobe'] as const;
export type Binary = typeof binaryNames[number];
export const nativeFilename = (name: Binary, windows: boolean) => name + (windows ? '.exe' : '');

function verifyBuildconf(buildconf: string) {
  if (!isLgplBuildconf(buildconf)) {
    throw new Refusal('unavailable', 'The packaged FFmpeg configuration must use LGPL-only options.');
  }
}

export function reportedVersion(name: Binary, output: string) {
  return new RegExp('^' + name + ' version (?:n)?([^\\s]+)', 'm').exec(output)?.[1];
}

export async function graphFileOption({ ffmpeg, run, signal }: { ffmpeg: string; run: RunProcess; signal: AbortSignal }) {
  const output = await run({ command: ffmpeg, args: ['-version'], signal, timeout: 5000 });
  const version = Number.parseInt(reportedVersion('ffmpeg', output) ?? '', 10);
  const utility = Number(/^libavutil\s+(\d+)\s*\./m.exec(output)?.[1]);
  // FFmpeg 9 removed the old switch. Keep the graph in a file on both versions to avoid command-line length limits.
  return version >= 9 || utility >= 61 ? '-/filter_complex' as const : '-filter_complex_script' as const;
}

async function json(path: string) {
  const info = await lstat(path);
  if (!info.isFile() || info.size > 65_536) throw new Refusal('unavailable', 'The packaged FFmpeg manifest is not a readable file.');
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

export async function verifyDistribution(required: {
  root: string; target: string; windows: boolean; run: RunProcess; signal: AbortSignal;
}) {
  const { root, target, windows, run, signal } = required;
  const manifest = distribution.parse(await json(join(root, 'manifest.json')));
  const pin = descriptor.parse(await json(join(root, 'package.json')));
  const artifacts = manifest.artifacts[target];
  if (!artifacts || pin.ffmpeg.version !== manifest.version) {
    throw new Refusal('unavailable', 'The packaged FFmpeg binaries were not built for this platform and pinned release.');
  }
  verifyBuildconf(artifacts.configure);
  const file = (name: Binary) => verifiedFile({
    file: join(root, 'bin', target, nativeFilename(name, windows)), expected: artifacts[name], signal,
  });
  const [ffmpeg, ffprobe] = await Promise.all([file('ffmpeg'), file('ffprobe')]);
  const commands = { ffmpeg, ffprobe };
  const checks = await Promise.allSettled(binaryNames.map(name => checkBinary({ run, name, command: commands[name],
    version: manifest.version, configure: artifacts.configure, signal })));
  for (const check of checks) {
    if (check.status === 'rejected') throw check.reason;
  }
  const flags = artifacts.configure.split(/\s+/);
  const optionalOpenH264 = target === openh264.target && artifacts.optionalOpenH264 === true &&
    openh264Flags.every(flag => flags.includes(flag));
  return { ffmpeg, ffprobe, version: manifest.version, source: 'package' as const, ...(optionalOpenH264 ? { optionalOpenH264 } : {}) };
}

async function verifiedFile({ file, expected, signal }: { file: string; expected: string; signal: AbortSignal }) {
  const info = await lstat(file);
  if (!info.isFile() || info.size === 0 || info.size > 256 * 1024 * 1024) {
    throw new Refusal('unavailable', 'The packaged FFmpeg executable is not a supported file.');
  }
  await access(file, constants.X_OK);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw new Refusal('unavailable', 'The packaged FFmpeg executable did not match its pinned checksum.');
  return file;
}

async function checkBinary(required: { run: RunProcess; name: Binary; command: string; version: string; configure: string; signal: AbortSignal }) {
  const { run, command, name, version, configure, signal } = required;
  const buildconf = await run({ command, args: ['-buildconf'], signal, timeout: 5000 });
  verifyBuildconf(buildconf);
  const flags = new Set(buildconf.split(/\s+/));
  if (!configure.split(/\s+/).slice(1).every(flag => flags.has(flag))) {
    throw new Refusal('unavailable', 'The packaged FFmpeg configuration does not match its manifest.');
  }
  const identity = await run({ command, args: ['-version'], signal, timeout: 5000 });
  if (reportedVersion(name, identity) !== version) throw new Refusal('unavailable', 'The packaged FFmpeg version does not match its manifest.');
}
