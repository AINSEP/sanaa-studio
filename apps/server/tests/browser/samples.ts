import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createSource } from '../fixtures/craft-live-media.js';

/** Only the source counts when a Craft fixture is made for itself. */
const unused = { engine: '', tool: '', mime: '', input: {} };
const run = promisify(execFile);
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect x="20" y="20" width="120" height="90" fill="#d33"/><circle cx="210" cy="110" r="60" fill="#36c"/></svg>';

/** One small generated file of each kind the editors open, made with the FFmpeg the machine has. */
export async function writeSamples(folder: string) {
  const at = (name: string) => join(folder, name);
  const ffmpeg = (...args: string[]) => run('ffmpeg', ['-loglevel', 'error', '-y', ...args]);
  const pattern = ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=2'];
  const tone = ['-f', 'lavfi', '-i', 'sine=440:d=2'];
  await Promise.all([
    ffmpeg(...pattern, '-frames:v', '1', at('still.png')),
    ffmpeg(...pattern, ...tone, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'aac', at('clip.mp4')),
    ffmpeg(...tone, at('tone.wav')),
    writeFile(at('shape.svg'), svg),
    ...['page.pdf', 'page.idml'].map(async name => writeFile(at(name), (await createSource({ ...unused, source: name }, folder))!)),
  ]);
  return at;
}
