import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { create, type Font } from 'fontkit';
import files from './default-text-files.json' with { type: 'json' };
import { glyphs, spaced } from './glyphs.js';

/**
 * Outlines one line of text that has no chosen font, or returns null when it has to stay as text: it is empty, or the
 * default typeface lacks a character.
 */
export function createDefaultTextOutline(required: { directory?: string } = {}) {
  const typeface = defaultTypeface(required.directory);
  return async (line: string) => outlineLine(typeface(), line);
}

/**
 * The files of the default typeface, read when first needed. Hebrew is left out of them on purpose, so that
 * right-to-left lines stay as text for the viewer to order.
 *
 * The files are WOFF rather than WOFF2 because fontkit misreads some WOFF2 outlines.
 */
export function defaultTypeface(directory?: string) {
  let loaded: Font[] | undefined;
  // A read that failed throws before anything is kept, so the next export tries it again.
  return () => loaded ??= load(directory ?? packagedDirectory());
}

/** Where the files are when the server runs from source; a built server is told where its own copy is. */
function packagedDirectory() {
  return join(dirname(createRequire(import.meta.url).resolve('@fontsource/arimo/package.json')), 'files');
}

function load(directory: string) {
  return files.map(name => create(readFileSync(join(directory, name))) as Font);
}

function outlineLine(fonts: readonly Font[], line: string) {
  // An accent is often typed or pasted as a letter and then a mark, so the two are composed where Unicode can.
  // Every kind of space is drawn as a plain one, which has the same advance. Fontkit cannot lay out a no-break space.
  const runs = split(fonts, spaced(line.normalize('NFC')));
  if (!runs?.length) return null;
  const pen = { x: 0 };
  return runs.flatMap(run => [...glyphs(run.font, { line: run.text, top: 0, pen })]).join('');
}

export type Run = { font: Font; text: string };

/** The typeface comes as one file for each script, so a line is cut where it needs the next file. */
export function split(fonts: readonly Font[], line: string) {
  const runs: Run[] = [];
  for (const character of line) {
    const code = character.codePointAt(0)!;
    const last = runs.at(-1);
    if (last?.font.hasGlyphForCodePoint(code)) {
      last.text += character;
      continue;
    }
    // A mark can only be placed on its letter by a file that holds both.
    if (last && /\p{M}/u.test(character)) return null;
    const font = fonts.find(candidate => candidate.hasGlyphForCodePoint(code));
    if (!font) return null;
    runs.push({ font, text: character });
  }
  return runs;
}
