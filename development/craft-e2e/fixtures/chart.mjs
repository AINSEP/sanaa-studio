import { writeFile } from 'node:fs/promises';
import { png } from '../../fixtures/image.mjs';
import { mediaWriter } from '../../fixtures/media.mjs';

const [output, variant] = process.argv.slice(2);
const size = { width: 640, height: 360 };
const colors = variant === 'soft-chart.png'
  ? 'format=rgb24,colorlevels=romin=0.25:gomin=0.25:bomin=0.25:romax=0.75:gomax=0.75:bomax=0.75,'
  : '';
// FFmpeg supplies the same pixels on both builds. The fixture writer encodes the PNG.
const { encode } = mediaWriter('ffmpeg', '.');
const pixels = encode(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=1', '-vf', colors + 'format=rgba',
  '-frames:v', '1', '-threads', '1', '-f', 'rawvideo', '-']);
await writeFile(output, png(pixels, size));
