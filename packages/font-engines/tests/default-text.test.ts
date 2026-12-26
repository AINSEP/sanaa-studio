import assert from 'node:assert/strict';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createDefaultTextOutline } from '../src/index.js';

const pathData = /^M[MLQCZ0-9.eE+,\s-]+$/;

test('default text is outlined in every script the typeface files cover', async () => {
  const outline = createDefaultTextOutline();
  for (const line of ['Poster', 'Łódź', 'Юг Ґ', 'Ω ά', 'ὰ', 'Việt', 'Café Ω Юг']) {
    assert.match((await outline(line)) ?? '', pathData, line);
  }
});

test('a line with a character the typeface lacks stays as text', async () => {
  const outline = createDefaultTextOutline();
  for (const line of ['', 'Poster 漢', 'שלום', 'Go →']) assert.equal(await outline(line), null, JSON.stringify(line));
});

test('a no-break space and a tab are drawn as spaces', async () => {
  const outline = createDefaultTextOutline();
  const spaced = await outline('a b');
  assert.equal(await outline('a\u00a0b'), spaced);
  assert.equal(await outline('a\tb'), spaced);
});

test('outlines are in ems, from the baseline, with the advances line breaking counts', async () => {
  const outline = createDefaultTextOutline();
  const numbers = async (line: string) => [...(await outline(line))!.matchAll(/-?[\d.]+(?:e-?\d+)?/g)].map(Number);
  const one = await numbers('H');
  const two = await numbers('HH');
  assert.ok(one.every((value, index) => index % 2 === 0 ? value >= 0 && value <= 1 : value >= -1 && value <= 0.01), 'H sits on the baseline.');
  // H advances 722 thousandths of the font size.
  assert.ok(Math.abs(two[one.length]! - one[0]! - 0.722) < 0.001, 'The second H starts one advance along.');
});

test('an accent typed as a separate mark is drawn as the accented letter', async () => {
  const outline = createDefaultTextOutline();
  assert.equal(await outline('Cafe\u0301'), await outline('Caf\u00e9'));
  // There is no single character for q with an acute, but one file holds both.
  assert.match((await outline('q\u0301')) ?? '', pathData);
});

test('a mark whose letter is in another file keeps the line as text', async () => {
  const outline = createDefaultTextOutline();
  // A Cyrillic o and a grave accent have no single character, and no file holds both.
  assert.match((await outline('\u043e')) ?? '', pathData);
  assert.match((await outline('o\u0300')) ?? '', pathData);
  assert.equal(await outline('\u043e\u0300'), null);
});

test('a typeface that could not be read is tried again', async context => {
  const root = await mkdtemp(join(tmpdir(), 'default-text-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'files');
  const outline = createDefaultTextOutline({ directory });
  await assert.rejects(outline('A'), { code: 'ENOENT' });
  const packaged = dirname(createRequire(import.meta.url).resolve('@fontsource/arimo/package.json'));
  await cp(join(packaged, 'files'), directory, { recursive: true });
  assert.match((await outline('A')) ?? '', pathData);
});
