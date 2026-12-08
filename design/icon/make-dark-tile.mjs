// Builds the black-tile Sanaa mark from the white-tile master, for light surfaces.
// The white tile is found by flood fill from the tile edge plus film-strip holes ringed by red, then
// repainted near-black. Its lightness ratio is kept, so the strip's soft shadow survives as a darker shade.
// Run from the repo root: node design/icon/make-dark-tile.mjs [master.png]
// Outputs: design/icon/sanaa-icon-dark-tile.png (1024, macOS grid) and apps/studio/src/brand/mark-dark-tile.png (128)
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sharp = createRequire(join(root, 'apps/server/package.json'))('sharp');
const master = process.argv[2] ?? join(root, 'design/icon/higgsfield/hf_20261207_202331_ced689b1-7f1c-4acb-8ad3-f78c7d54882e.png');

const N = 896; // the master's tile, cropped just inside its edge line (same crop as make-app-icon.mjs)
const RADIUS = 0.2237;
const TOP = [30, 30, 33]; // tile colour at the top edge
const BOTTOM = [14, 14, 16]; // and at the bottom edge
const WHITE = 243; // the master tile's mean lightness, the reference for shading

const { data } = await sharp(master).extract({ left: 64, top: 64, width: N, height: N }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const at = (x, y) => (y * N + x) * 3;
const light = i => (data[i] + data[i + 1] + data[i + 2]) / 3;
const spread = i => Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
const tileLike = i => spread(i) <= 26 && light(i) >= 132 && data[i + 2] >= data[i] - 6;
const reddish = i => data[i] > 150 && data[i] - data[i + 1] > 45 && data[i] - data[i + 2] > 45;

const filled = new Uint8Array(N * N);
const fill = seeds => {
  const stack = [...seeds];
  while (stack.length) {
    const p = stack.pop();
    if (filled[p]) continue;
    filled[p] = 1;
    const x = p % N, y = (p - x) / N;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const q = ny * N + nx;
      if (!filled[q] && tileLike(q * 3)) stack.push(q);
    }
  }
};

// The tile itself: everything tile-coloured reachable from the outer band.
const band = [];
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  if ((x < 24 || y < 24 || x >= N - 24 || y >= N - 24) && tileLike(at(x, y))) band.push(y * N + x);
}
fill(band);

// Enclosed tile showing through the S: its two bowls and the film-strip holes. They are bounded by the red
// strip or the navy handle; the silver ferrule's own light patches are bounded by grey and stay as they are.
const navy = i => data[i + 2] - data[i] > 30 && light(i) < 130;
const seen = new Uint8Array(N * N);
let holes = 0;
const islands = [];
for (let p = 0; p < N * N; p++) {
  if (filled[p] || seen[p] || !tileLike(p * 3)) continue;
  const island = [], stack = [p];
  seen[p] = 1;
  while (stack.length) {
    const q = stack.pop();
    island.push(q);
    const x = q % N, y = (q - x) / N;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const r = ny * N + nx;
      if (!seen[r] && tileLike(r * 3)) { seen[r] = 1; stack.push(r); }
    }
  }
  if (island.length < 4) continue;
  // Sample a 5 px halo around the island, past the anti-aliased and shaded edge.
  const member = new Set(island), halo = new Set();
  for (const q of island) {
    const x = q % N, y = (q - x) / N;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const r = ny * N + nx;
      if (!member.has(r) && !filled[r]) halo.add(r);
    }
  }
  let bounded = 0;
  for (const r of halo) if (reddish(r * 3) || navy(r * 3)) bounded++;
  const share = halo.size ? bounded / halo.size : 0;
  islands.push({ size: island.length, share: +share.toFixed(2), x: island[0] % N, y: Math.floor(island[0] / N) });
  if (share >= 0.12) { for (const q of island) filled[q] = 1; holes++; }
}
if (process.env.DEBUG_ISLANDS) console.log(islands.filter(i => i.size > 30 || i.share < 0.12));

const out = Buffer.alloc(N * N * 4);
for (let y = 0; y < N; y++) {
  const t = y / (N - 1);
  const base = TOP.map((c, k) => c + (BOTTOM[k] - c) * t);
  for (let x = 0; x < N; x++) {
    const p = y * N + x, i = p * 3, o = p * 4;
    out[o + 3] = 255;
    if (filled[p]) {
      const shade = Math.min(1.08, light(i) / WHITE);
      for (let k = 0; k < 3; k++) out[o + k] = Math.round(base[k] * shade);
      continue;
    }
    // Edge pixels still carry some white from the tile: pull them toward the new tile by how light they are.
    const edge = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].some(([nx, ny]) => nx >= 0 && ny >= 0 && nx < N && ny < N && filled[ny * N + nx]);
    const mix = edge ? Math.max(0, Math.min(1, (light(i) - 110) / 140)) * 0.85 : 0;
    for (let k = 0; k < 3; k++) out[o + k] = Math.round(data[i + k] * (1 - mix) + base[k] * mix);
  }
}

const roundedMask = size => Buffer.from(`<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" rx="${Math.round(size * RADIUS)}" fill="#fff"/></svg>`);
const face = async size => {
  const scaled = await sharp(out, { raw: { width: N, height: N, channels: 4 } }).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
  return sharp(scaled).composite([{ input: roundedMask(size), blend: 'dest-in' }]).png().toBuffer();
};
const transparent = size => sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });

// macOS grid preview, matching sanaa-icon.png.
const grid = 824, offset = 100;
await transparent(1024).composite([{ input: await face(grid), left: offset, top: offset }]).png().toFile(join(root, 'design/icon/sanaa-icon-dark-tile.png'));

// In-app mark: same 4% margin as favicon.png.
await mkdir(join(root, 'apps/studio/src/brand'), { recursive: true });
const margin = Math.round(128 * 0.04);
await transparent(128).composite([{ input: await face(128 - margin * 2), left: margin, top: margin }]).png().toFile(join(root, 'apps/studio/src/brand/mark-dark-tile.png'));
console.log(`Dark tile written (${holes} enclosed regions repainted).`);
