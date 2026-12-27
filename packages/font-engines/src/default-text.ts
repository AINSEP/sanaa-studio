import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { create, type Font } from 'fontkit';
import files from './default-text-files.json' with { type: 'json' };
import { glyphs } from './outline.js';

/**
 * Outlines one line of text that has no chosen font, or returns null when it has to stay as text: it is empty, or the
 * default typeface lacks a character. Hebrew is left out of the files on purpose, so that right-to-left lines stay as
 * text for the viewer to order.
 *
 * The files are WOFF rather than WOFF2 because fontkit misreads some WOFF2 outlines.
 */
export function createDefaultTextOutline(required: { directory?: string } = {}) {
  let loaded: Promise<Font[]> | undefined;
  return async (line: string) => {
    loaded ??= load(required.directory ?? packagedDirectory()).catch((error: unknown) => {
      // A read that failed is tried again by the next export, not remembered until a restart.
      loaded = undefined;
      throw error;
    });
    return outlineLine(await loaded, line);
  };
}

/** Where the files are when the server runs from source; a built server is told where its own copy is. */
function packagedDirectory() {
  return join(dirname(createRequire(import.meta.url).resolve('@fontsource/arimo/package.json')), 'files');
}

function load(directory: string) {
  return Promise.all(files.map(async name => create(await readFile(join(directory, name))) as Font));
}

function outlineLine(fonts: readonly Font[], line: string) {
  // An accent is often typed or pasted as a letter and then a mark, so the two are composed where Unicode can.
  // Every kind of space is drawn as a plain one, which has the same advance. Fontkit cannot lay out a no-break space.
  const runs = split(fonts, line.normalize('NFC').replace(/\s/g, ' '));
  if (!runs?.length) return null;
  const pen = { x: 0 };
  return runs.flatMap(run => [...glyphs(run.font, { line: run.text, top: 0, pen })]).join('');
}

/** The typeface comes as one file for each script, so a line is cut where it needs the next file. */
function split(fonts: readonly Font[], line: string) {
  const runs: { font: Font; text: string }[] = [];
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
