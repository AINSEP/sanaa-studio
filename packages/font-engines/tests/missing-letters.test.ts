import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { create, type Font } from 'fontkit';
import { wrapText } from '@sanaa/contracts';
import { createDefaultTextOutline, createOpenTypeEngine } from '../src/index.js';

// Abel has Latin letters and no Cyrillic, Greek or Chinese ones.
const bytes = await readFile(new URL('../../../features/fonts/tests/fixtures/Abel-Regular.ttf', import.meta.url));
const abel = create(Buffer.from(bytes)) as Font;
const engine = createOpenTypeEngine();
const outline = (text: string, width?: number) => engine.outline({ bytes, text, width });
const path = (text: string, width?: number) => {
  const drawn = outline(text, width);
  assert.equal(typeof drawn, 'string', text + ' is drawn whole');
  return drawn as string;
};
const advance = (text: string) => abel.layout(text).advanceWidth / abel.unitsPerEm;
/** The same path, moved right by so many ems. */
const moved = (data: string, x: number) => data.replace(/(-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?)/g,
  (_, left: string, top: string) => `${Number(left) + x} ${top}`);
const numbers = (data: string) => (data.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
function assertSame(actual: string, expected: string, message: string) {
  const found = numbers(actual), wanted = numbers(expected);
  assert.equal(found.length, wanted.length, message);
  assert.ok(wanted.every((value, index) => Math.abs(found[index]! - value) < 0.0001), message);
}

test('letters the chosen typeface lacks are drawn in the default typeface, in their place', async () => {
  const fallback = createDefaultTextOutline();
  const cyrillic = (await fallback('Юг'))!;
  assert.equal(path('Юг'), cyrillic);
  const before = path('AV ');
  assertSame(path('AV Юг'), before + moved(cyrillic, advance('AV ')), 'the Russian word follows the Latin one');
  assertSame(path('Юг A'), cyrillic + moved(path('A'), numbers((await fallback('ЮгH'))!.slice(cyrillic.length))[0]!
    - numbers((await fallback('H'))!)[0]! + advance(' ')), 'and the chosen typeface takes over again');
  assert.equal(path('A\nΩ'), path('A') + (await fallback('Ω'))!.replace(/(-?[\d.]+) (-?[\d.]+)/g,
    (_, x: string, y: string) => `${x} ${Math.round((Number(y) + 1.2) * 100_000) / 100_000}`), 'on the same baseline');
});

test('a mark stays with its letter', async () => {
  const fallback = createDefaultTextOutline();
  // Cyrillic short i typed as a letter and a breve.
  assert.equal(path('\u0438\u0306'), await fallback('\u0439'));
  // Abel has the accented letter and not always the loose mark.
  assert.equal(path('Cafe\u0301 Ω').startsWith(path('Caf\u00e9 ')), true);
});

test('text the chosen typeface has is drawn exactly as before', () => {
  // Recorded from the engine as it was before it looked for missing letters. Abel lacks the soft hyphen and the joiner
  // here, which draw nothing, so they are not missing letters.
  const recorded: [string, number | undefined, string][] = [
    ['Studio AV, fi \u00e9 To\tWa\u00a0y\u00ad\u200d\nsecond', undefined, '484279cac7a654d07a3b586687c99b1603a318e2bb433c153bd8f5f216de4a49'],
    ['A long paragraph of Latin words to wrap', 4, '6230ebf511b3c6bcbd9fcfdadf05ee783929e40594eed12706e3b8672c9783fe'],
  ];
  for (const [text, width, hash] of recorded) assert.equal(createHash('sha256').update(path(text, width)).digest('hex'), hash, text);
});

test('a line neither typeface can draw is handed back as text, and the other lines stay outlined', () => {
  assert.deepEqual(outline('A\nПривет 漢\n🚀'), { path: path('A'), lines: [{ row: 1, text: 'Привет 漢' }, { row: 2, text: '🚀' }] });
  // Hebrew is ordered by the viewer.
  assert.deepEqual(outline('שלום'), { path: '', lines: [{ row: 0, text: 'שלום' }] });
});

test('lines break by the typeface that draws each letter', async () => {
  const fallback = createDefaultTextOutline();
  const words = 'Studio Привет';
  const russian = numbers((await fallback('ПриветH'))!.slice((await fallback('Привет'))!.length))[0]!
    - numbers((await fallback('H'))!)[0]!;
  const width = advance('Studio ') + russian;
  assert.equal(path(words, width + 0.01), path(words));
  assert.equal(path(words, width - 0.01), path('Studio\nПривет'));
});

test('a line left as text is broken as default text is', () => {
  // Abel would fit more on a line than the default typeface, which draws a line left as text.
  const drawn = outline('mmmmm mmmmm 漢', 5);
  assert.ok(typeof drawn === 'object');
  assert.ok(drawn.lines.some(line => line.text.includes('漢')));
  for (const line of drawn.lines) assert.deepEqual(wrapText(line.text, 5), [line.text], line.text + ' fits its box');
});

test('a default typeface that cannot be read is not reported as a bad font', () => {
  const lost = createOpenTypeEngine({ directory: '/nonexistent' });
  assert.equal(lost.outline({ bytes, text: 'A' }), path('A'));
  assert.throws(() => lost.outline({ bytes, text: 'Ω' }), { code: 'ENOENT' });
});
