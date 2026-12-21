/** Distance between two baselines, as a multiple of the font size. */
export const textLineHeight = 1.2;

/** The lines the writer made with Enter. */
export const hardLines = (text: string) => text.split(/\r\n?|\n/);

// Helvetica and Arial advance widths from space to tilde, in thousandths of the font size. The export runs without a
// browser and cannot measure text, so the canvas and the export both break lines by this table.
const widths = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const wide = /[\p{Extended_Pictographic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF60]/u;
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const split = (text: string) => Array.from(segmenter.segment(text), part => part.segment);

function advance(glyph: string) {
  // An accented letter is as wide as its base letter.
  const known = widths[glyph.normalize('NFD').charCodeAt(0) - 32];
  return known ?? (wide.test(glyph) ? 1000 : 600);
}
const measure = (glyphs: string[]) => glyphs.reduce((sum, glyph) => sum + advance(glyph), 0);

function wrapLine(line: string, limit: number) {
  const lines: string[] = [];
  let current = '', used = 0;
  function wrap() {
    lines.push(current);
    current = '';
    used = 0;
  }
  for (const [, gap = '', word = ''] of line.matchAll(/( *)([^ -]*-*)/g)) {
    const glyphs = split(word), space = measure(split(gap));
    if (current && word && used + space + measure(glyphs) > limit) wrap();
    else {
      current += gap;
      used += space;
    }
    // A word that is wider than the whole box breaks between letters.
    for (const glyph of glyphs) {
      if (current && used + advance(glyph) > limit) wrap();
      current += glyph;
      used += advance(glyph);
    }
  }
  return [...lines, current];
}

/** Break text into the lines that fit a box. `width` is the box width as a multiple of the font size. */
export function wrapText(text: string, width: number) {
  return hardLines(text).flatMap(line => wrapLine(line, Math.round(width * 1000)));
}
