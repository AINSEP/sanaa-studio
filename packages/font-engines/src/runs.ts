import type { Font } from 'fontkit';
import { split, type Run } from './default-text.js';
import { spaced } from './glyphs.js';

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
// These draw nothing of their own, and Fontkit hides them whether or not the font has them.
const ignorable = /\p{Default_Ignorable_Code_Point}/u;
// Cutting such a line between typefaces would put its parts in the wrong order.
const rightToLeft = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;

const has = (font: Font, text: string) =>
  [...text].every(character => ignorable.test(character) || font.hasGlyphForCodePoint(character.codePointAt(0)!));

/** The chosen typeface's spelling of a letter with its marks, or undefined when it lacks any of them. */
const spelled = (font: Font, letter: string) => [letter, letter.normalize('NFC')].find(text => has(font, text));

/** Cuts a line, letter by letter, into what the chosen typeface draws and what it lacks. */
function stretches(chosen: Font, line: string) {
  const parts: { own: boolean; text: string }[] = [];
  for (const { segment } of segmenter.segment(line)) {
    const known = spelled(chosen, segment);
    const own = known !== undefined, text = known ?? segment.normalize('NFC');
    const last = parts.at(-1);
    if (last?.own === own) last.text += text;
    else parts.push({ own, text });
  }
  return parts;
}

/**
 * Which typeface draws each part of a line: the chosen one, and the default one for the letters it lacks. Null when the
 * line has to stay as text, because neither can draw some character of it.
 */
export function runsOf(chosen: Font, line: string, fallback: () => readonly Font[]): Run[] | null {
  const text = spaced(line);
  // A line the chosen typeface has whole is laid out in one piece, with its own kerning throughout.
  if (has(chosen, text)) return [{ font: chosen, text }];
  const parts = stretches(chosen, text);
  if (rightToLeft.test(text) && parts.some(part => part.own)) return null;
  const runs = parts.map(part => part.own ? [{ font: chosen, text: part.text }] : split(fallback(), part.text));
  return runs.every(run => run !== null) ? runs.flat() : null;
}
