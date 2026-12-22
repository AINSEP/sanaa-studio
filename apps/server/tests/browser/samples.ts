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
    writeFile(at('page.pdf'), onePage()),
    createSource({ ...unused, source: 'page.idml' }, folder).then(bytes => writeFile(at('page.idml'), bytes!)),
  ]);
  return at;
}

/** The pixels of a picture file, as raw RGB. */
export async function pixels(path: string) {
  const { stdout } = await run('ffmpeg', ['-loglevel', 'error', '-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}

/** A page with a word on it, so that turning it shows. */
function onePage() {
  const content = 'BT /F1 36 Tf 60 150 Td (Sample page) Tj ET';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Contents 4 0 R/Resources<</Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>',
    '<</Length ' + content.length + '>>stream\n' + content + '\nendstream',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += index + 1 + ' 0 obj' + object + 'endobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  return body + 'xref\n0 5\n0000000000 65535 f \n' + offsets.join('') + 'trailer<</Size 5/Root 1 0 R>>\nstartxref\n' + body.length + '\n%%EOF\n';
}
