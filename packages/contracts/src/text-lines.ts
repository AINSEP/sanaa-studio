/** Distance between two baselines, as a multiple of the font size. */
export const textLineHeight = 1.2;
/** The typeface of text with no chosen font, on the canvas and in exports. Its advances are the ones `wrapText` counts. */
export const defaultTextFont = { family: 'Arimo', ascent: 1854 / 2048, descent: 434 / 2048 } as const;
/** What canvas and SVG text names: a program that opens an export may not have the default typeface. */
export const defaultTextFamilies = 'Arimo, sans-serif';

/** The lines the writer made with Enter. */
export const hardLines = (text: string) => text.split(/\r\n?|\n/);

// Helvetica and Arial advance widths from space to tilde, in thousandths of the font size. The export runs without a
// browser and cannot measure text, so the canvas and the export both break lines of the default typeface by this table.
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
/** How wide a run of text is, in thousandths of the font size. */
type Measure = (run: string) => number;
/** How wide a run is in the default typeface. */
export const defaultWidth: Measure = run => split(run).reduce((sum, glyph) => sum + advance(glyph), 0);

/** Collects the lines of one paragraph and tracks how much of the last one is used. */
function lineWriter(limit: number) {
  const lines = [''];
  let used = 0;
  const over = (size: number) => used + size > limit;
  const full = (size: number) => lines.at(-1) !== '' && over(size);
  function wrap() {
    lines.push('');
    used = 0;
  }
  function add(text: string, size: number) {
    lines[lines.length - 1] += text;
    used += size;
  }
  return { lines, over, full, wrap, add };
}

type Writer = ReturnType<typeof lineWriter>;

/**
 * A word that fits is added as it was measured, because a typeface may set its letters closer together than one by
 * one. A word that is wider than the whole box breaks between letters.
 */
function addWord({ over, full, wrap, add }: Writer, word: string, measure: Measure) {
  const size = measure(word);
  if (!over(size)) return add(word, size);
  for (const glyph of split(word)) {
    const width = measure(glyph);
    if (full(width)) wrap();
    add(glyph, width);
  }
}

function wrapLine(line: string, limit: number, measure: Measure) {
  const writer = lineWriter(limit);
  for (const [, gap = '', word = ''] of line.matchAll(/( *)([^ -]*-*)/g)) {
    const space = measure(gap);
    if (word && writer.full(space + measure(word))) writer.wrap();
    else writer.add(gap, space);
    addWord(writer, word, measure);
  }
  return writer.lines;
}

/**
 * Break text into the lines that fit a box. `width` is the box width as a multiple of the font size. Text in a chosen
 * typeface passes that typeface's `measure`.
 */
export function wrapText(text: string, width: number, measure: Measure = defaultWidth) {
  return hardLines(text).flatMap(line => wrapLine(line, Math.round(width * 1000), measure));
}

/** The font size of a text layer in its box, and the width its lines break at as a multiple of that size. */
export function textLayout(box: { width: number; height: number }, fontSize?: number) {
  const size = fontSize ?? box.height * 0.8;
  return { size, width: box.width / size };
}
