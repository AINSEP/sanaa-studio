// Builds every app icon file from one Higgsfield master (1024 px, rounded tile on a light surround).
// Run from the repo root: node design/icon/make-app-icon.mjs [master.png]
// Outputs: design/icon/sanaa-icon.png, apps/desktop/build/icon.{icns,ico,png}, apps/studio/src/favicon.png
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sharp = createRequire(join(root, 'apps/server/package.json'))('sharp');
const master = process.argv[2] ?? join(root, 'design/icon/higgsfield/hf_20261207_202331_ced689b1-7f1c-4acb-8ad3-f78c7d54882e.png');

// The master's tile spans 62..961 on both axes; crop just inside its edge line.
const TILE = { left: 64, top: 64, width: 896, height: 896 };
const CANVAS = 1024;
const GRID = 824; // Apple macOS icon grid: 824 px tile, 100 px margin on a 1024 canvas.
const RADIUS = 0.2237; // corner radius as a share of the tile, a little rounder than the master's so no surround shows.

const roundedMask = size => Buffer.from(`<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" rx="${Math.round(size * RADIUS)}" fill="#fff"/></svg>`);

async function tile(size) {
  const raw = await sharp(master).extract(TILE).resize(size, size, { kernel: 'lanczos3' }).ensureAlpha().toBuffer();
  return sharp(raw).composite([{ input: roundedMask(size), blend: 'dest-in' }]).png().toBuffer();
}

async function macIcon() {
  const face = await tile(GRID);
  const offset = (CANVAS - GRID) / 2;
  const shadowShape = await sharp({ create: { width: CANVAS, height: CANVAS, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(`<svg width="${CANVAS}" height="${CANVAS}" xmlns="http://www.w3.org/2000/svg"><rect x="${offset}" y="${offset + 10}" width="${GRID}" height="${GRID}" rx="${Math.round(GRID * RADIUS)}" fill="rgba(0,0,0,0.30)"/></svg>`) }])
    .png().toBuffer();
  const shadow = await sharp(shadowShape).blur(14).png().toBuffer();
  return sharp(shadow).composite([{ input: face, left: offset, top: offset }]).png().toBuffer();
}

// Windows and favicons have no Apple grid: the tile fills the square with a small margin.
async function fullTile(size) {
  const margin = Math.max(1, Math.round(size * 0.04));
  const face = await tile(size - margin * 2);
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: face, left: margin, top: margin }]).png().toBuffer();
}

function ico(images) {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, at); header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8); header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map(image => image.data)]);
}

const build = join(root, 'apps/desktop/build');
await mkdir(build, { recursive: true });
const mac = await macIcon();
await writeFile(join(root, 'design/icon/sanaa-icon.png'), mac);
await sharp(mac).resize(512, 512).png().toFile(join(build, 'icon.png'));

const work = await mkdtemp(join(tmpdir(), 'sanaa-icon-'));
try {
  const iconset = join(work, 'icon.iconset');
  await mkdir(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    await sharp(mac).resize(size, size, { kernel: 'lanczos3' }).png().toFile(join(iconset, `icon_${size}x${size}.png`));
    await sharp(mac).resize(size * 2, size * 2, { kernel: 'lanczos3' }).png().toFile(join(iconset, `icon_${size}x${size}@2x.png`));
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(build, 'icon.icns')]);
} finally { await rm(work, { recursive: true, force: true }); }

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
await writeFile(join(build, 'icon.ico'), ico(await Promise.all(icoSizes.map(async size => ({ size, data: await fullTile(size) })))));
await writeFile(join(root, 'apps/studio/src/favicon.png'), await fullTile(128));
console.log('Icons written from', master);
