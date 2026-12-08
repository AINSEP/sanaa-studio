// Round 2 of the app icon: the paint-stripe clapperboard (concept A) with a paintbrush over it,
// so the icon says "edit video" and "edit pictures". Draws three placements, renders 1024px PNGs
// and a comparison sheet with Dock-sized previews. Run: node design/icon/make-clapper-brush.mjs
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('./concepts/', import.meta.url));
mkdirSync(out, { recursive: true });

const C = { red: '#E2583E', gold: '#F2A541', teal: '#1F8A70', indigo: '#2B3A67', ink: '#1B1B1F', cream: '#F6EFE3' };

const defs = `
<linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
<pattern id="st" width="280" height="90" patternUnits="userSpaceOnUse" patternTransform="skewX(-32)">
<rect width="70" height="90" fill="${C.red}"/><rect x="70" width="70" height="90" fill="${C.gold}"/>
<rect x="140" width="70" height="90" fill="${C.teal}"/><rect x="210" width="70" height="90" fill="${C.cream}"/></pattern>
<linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7BE62"/><stop offset="1" stop-color="#D9862A"/></linearGradient>
<linearGradient id="metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E4E7EC"/><stop offset=".5" stop-color="#B9BEC7"/><stop offset="1" stop-color="#7F8590"/></linearGradient>
<linearGradient id="bristle" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.red}"/><stop offset=".55" stop-color="${C.red}"/><stop offset=".7" stop-color="#5A3A2A"/><stop offset="1" stop-color="#3B2A20"/></linearGradient>`;

const tile = `<rect x="100" y="100" width="824" height="824" rx="185" fill="${C.indigo}"/><rect x="100" y="100" width="824" height="824" rx="185" fill="url(#sh)"/>`;

const clapper = `
<rect x="222" y="450" width="580" height="350" rx="40" fill="${C.ink}"/>
<rect x="222" y="450" width="580" height="90" rx="20" fill="url(#st)"/>
<g transform="rotate(-16 236 440)"><rect x="222" y="340" width="580" height="90" rx="20" fill="url(#st)"/></g>
<circle cx="250" cy="445" r="22" fill="${C.cream}"/>`;

// A brush drawn pointing left with its tip at (0,0); callers place it with a transform.
const brushShape = `
<path d="M0 0 C40 -10 100 -38 150 -36 L150 36 C100 38 40 10 0 0 Z" fill="url(#bristle)"/>
<rect x="148" y="-40" width="84" height="80" rx="10" fill="url(#metal)"/>
<rect x="170" y="-40" width="6" height="80" fill="#6E747E" opacity=".6"/><rect x="204" y="-40" width="6" height="80" fill="#6E747E" opacity=".6"/>
<path d="M230 -32 L520 -18 Q562 -16 562 0 Q562 16 520 18 L230 32 Z" fill="url(#wood)"/>
<circle cx="530" cy="0" r="7" fill="#B86E1F"/>`;
const brush = (x, y, angle, scale) => `
<g transform="translate(${x + 10} ${y + 14}) rotate(${angle}) scale(${scale})" opacity=".35"><g fill="#000">${brushShape.replace(/fill="[^"]*"/g, '')}</g></g>
<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})">${brushShape}</g>`;

const stroke = (d, width) => `<path d="${d}" fill="none" stroke="${C.red}" stroke-width="${width}" stroke-linecap="round"/>`;

const variants = [
  ['d-clapper-brush-front', 'D · Brush across the board',
    `${clapper}${stroke('M282 715 C330 640 390 735 455 675', 34)}${brush(455, 675, -40, 0.85)}`],
  ['e-clapper-brush-big', 'E · Big brush, corner to corner',
    `${clapper}${stroke('M250 840 C300 790 300 760 345 735', 40)}${brush(330, 745, -45, 1.05)}`],
];

const comps = [];
for (const [i, [name, , body]] of variants.entries()) {
  const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs>${defs}</defs>${tile}${body}</svg>`;
  writeFileSync(`${out}${name}.svg`, text);
  const buf = Buffer.from(text);
  await sharp(buf, { density: 144 }).resize(1024, 1024).png().toFile(`${out}${name}.png`);
  const x = 50 + i * 500;
  comps.push({ input: await sharp(buf).resize(400, 400).png().toBuffer(), left: x, top: 60 });
  comps.push({ input: await sharp(buf).resize(64, 64).png().toBuffer(), left: x + 150, top: 540 });
  comps.push({ input: await sharp(buf).resize(32, 32).png().toBuffer(), left: x + 240, top: 556 });
}
const labels = variants.map(([, label], i) =>
  `<text x="${250 + i * 500}" y="505" font-family="Helvetica" font-size="26" font-weight="bold" text-anchor="middle" fill="#222">${label}</text>`).join('');
const W = 50 + variants.length * 500;
const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="680"><rect width="100%" height="100%" fill="#ECECEC"/>${labels}
<text x="${W / 2}" y="655" font-family="Helvetica" font-size="20" text-anchor="middle" fill="#666">Small sizes: how each looks in the Dock and in Finder lists</text></svg>`;
await sharp(Buffer.from(bg)).composite(comps).png().toFile(`${out}clapper-brush-sheet.png`);
console.log('ok');
