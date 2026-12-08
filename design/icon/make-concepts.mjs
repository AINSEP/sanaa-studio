// Draws the app-icon concepts as SVG (macOS icon grid: 824px rounded square on a 1024 canvas)
// and renders PNGs plus a side-by-side comparison sheet. Run from apps/desktop so `sharp` resolves.
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('./concepts/', import.meta.url));
mkdirSync(out, { recursive: true });

const C = { red: '#E2583E', gold: '#F2A541', teal: '#1F8A70', indigo: '#2B3A67', ink: '#1B1B1F', cream: '#F6EFE3', berry: '#C2306B', sky: '#3E8ED0' };
const shine = '<linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>';
const tile = (fill) => `<rect x="100" y="100" width="824" height="824" rx="185" fill="${fill}"/><rect x="100" y="100" width="824" height="824" rx="185" fill="url(#sh)"/>`;
const svg = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs>${shine}${defs}</defs>${body}</svg>`;

const stripes = `<pattern id="st" width="280" height="90" patternUnits="userSpaceOnUse" patternTransform="skewX(-32)">
<rect width="70" height="90" fill="${C.red}"/><rect x="70" width="70" height="90" fill="${C.gold}"/>
<rect x="140" width="70" height="90" fill="${C.teal}"/><rect x="210" width="70" height="90" fill="${C.cream}"/></pattern>`;
const clapper = svg(stripes, `${tile(C.indigo)}
<rect x="222" y="450" width="580" height="350" rx="40" fill="${C.ink}"/>
<rect x="222" y="450" width="580" height="90" rx="20" fill="url(#st)"/>
<g transform="rotate(-16 236 440)"><rect x="222" y="340" width="580" height="90" rx="20" fill="url(#st)"/></g>
<circle cx="250" cy="445" r="22" fill="${C.cream}"/>
<rect x="282" y="600" width="300" height="26" rx="13" fill="${C.cream}" opacity=".85"/>
<rect x="282" y="666" width="200" height="26" rx="13" fill="${C.cream}" opacity=".5"/>
<path d="M650 615 q60 30 70 95 q-55 -10 -88 -60 z" fill="${C.gold}"/>`);

const playDefs = `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.ink}"/><stop offset="1" stop-color="${C.indigo}"/></linearGradient>
<linearGradient id="pl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.gold}"/><stop offset=".55" stop-color="${C.red}"/><stop offset="1" stop-color="${C.berry}"/></linearGradient>`;
const play = svg(playDefs, `${tile('url(#bg)')}
<path d="M395 330 L715 512 L395 694 Z" fill="none" stroke="url(#pl)" stroke-width="96" stroke-linejoin="round"/>
<path d="M372 300 L740 512" stroke="${C.gold}" stroke-width="10" stroke-linecap="round" opacity=".55"/>
<path d="M370 725 L742 516" stroke="${C.berry}" stroke-width="8" stroke-linecap="round" opacity=".45"/>
<path d="M355 360 L355 668" stroke="${C.red}" stroke-width="9" stroke-linecap="round" opacity=".5"/>
<circle cx="745" cy="640" r="18" fill="${C.teal}"/><circle cx="782" cy="690" r="10" fill="${C.teal}" opacity=".7"/>`);

const petalColors = [C.red, C.gold, C.teal, C.indigo, C.berry, C.sky];
const petals = petalColors.map((fill, k) =>
  `<ellipse cx="512" cy="345" rx="112" ry="185" fill="${fill}" opacity=".82" transform="rotate(${k * 60} 512 512)"/>`).join('');
const aperture = svg('', `${tile(C.cream)}${petals}
<circle cx="512" cy="512" r="78" fill="${C.ink}"/><circle cx="488" cy="488" r="20" fill="${C.cream}" opacity=".8"/>`);

const items = [['a-paint-clapper', 'A · Paint clapper', clapper], ['b-brush-play', 'B · Brush play', play], ['c-paint-aperture', 'C · Paint aperture', aperture]];
const comps = [];
for (const [i, [name, , text]] of items.entries()) {
  writeFileSync(`${out}${name}.svg`, text);
  const buf = Buffer.from(text);
  await sharp(buf, { density: 144 }).resize(1024, 1024).png().toFile(`${out}${name}.png`);
  const x = 50 + i * 500;
  comps.push({ input: await sharp(buf).resize(400, 400).png().toBuffer(), left: x, top: 60 });
  comps.push({ input: await sharp(buf).resize(64, 64).png().toBuffer(), left: x + 150, top: 540 });
  comps.push({ input: await sharp(buf).resize(32, 32).png().toBuffer(), left: x + 240, top: 556 });
}
const labels = items.map(([, label], i) =>
  `<text x="${250 + i * 500}" y="505" font-family="Helvetica" font-size="30" font-weight="bold" text-anchor="middle" fill="#222">${label}</text>`).join('');
const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="680"><rect width="100%" height="100%" fill="#ECECEC"/>${labels}
<text x="750" y="655" font-family="Helvetica" font-size="20" text-anchor="middle" fill="#666">Small sizes: how each looks in the Dock and in Finder lists</text></svg>`;
await sharp(Buffer.from(bg)).composite(comps).png().toFile(`${out}concepts-sheet.png`);
console.log('ok', out);
