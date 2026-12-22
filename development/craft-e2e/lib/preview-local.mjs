import { execFile } from 'node:child_process';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const limits = { timeout: 30_000, maxBuffer: 256 * 1024 };

export async function videoDuration(path) {
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1', path], limits);
  const seconds = Number(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('No usable duration for ' + path);
  return Math.round(seconds * 1000);
}

export function sampleTimes(durationMs, count) {
  return Array.from({ length: count }, (_, index) => Math.floor((index + 0.5) * durationMs / count));
}

export async function localVideo({ path, directory, durationMs }, count) {
  const files = [];
  const milliseconds = durationMs || await videoDuration(path);
  for (const [index, time] of sampleTimes(milliseconds, count).entries()) {
    const png = join(directory, 'frame-' + (index + 1) + '.png');
    await exec('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-ss', String(time / 1000), '-i', path,
      '-map', '0:v:0', '-frames:v', '1', '-threads', '1', png], limits);
    if (!(await stat(png)).size) throw new Error('FFmpeg produced an empty frame at ' + time + ' ms.');
    files.push(png);
  }
  return files;
}

export async function localPdf({ path, directory }, count) {
  const prefix = 'local-page';
  await exec('pdftoppm', ['-f', '1', '-l', String(count), '-r', '96', '-png', path, join(directory, prefix)], limits);
  return (await readdir(directory)).filter(file => file.startsWith(prefix + '-') && file.endsWith('.png'))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(0, count).map(file => join(directory, file));
}
