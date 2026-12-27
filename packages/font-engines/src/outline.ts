import { create, type Font } from 'fontkit';
import { defaultWidth, fontBytesLimit, fontOutline, fontOutlineLimit, hardLines, label, Refusal, textLineHeight, wrapText, type FontFormat,
  type TextOutline } from '@sanaa/contracts';
import { defaultTypeface } from './default-text.js';
import { glyphs } from './glyphs.js';
import { runsOf } from './runs.js';

const invalid = () => new Refusal('invalid_input', 'Choose a readable TrueType (.ttf) or OpenType (.otf) font.');
/** `directory` holds the default typeface, for the letters a chosen one lacks; a built server is told where. */
export function createOpenTypeEngine(required: { directory?: string } = {}) {
  const fallback = defaultTypeface(required.directory);
  return {
    inspect(bytes: Uint8Array) {
      try {
        const { font, format } = open(bytes);
        return { name: label.safeParse(font.familyName).data ?? 'Imported font', format };
      } catch (error) {
        if (error instanceof Refusal) throw error;
        throw invalid();
      }
    },
    outline({ bytes, text, width }: { bytes: Uint8Array; text: string; width?: number }) {
      try {
        const { font } = open(bytes);
        const runs = (line: string) => runsOf(font, line, fallback);
        return draw(runs, width === undefined ? hardLines(text) : fit(runs, text, width));
      }
      catch (error) {
        if (error instanceof Refusal) throw error;
        // A system error, from reading the default typeface, says nothing against the chosen font.
        if (error instanceof Error && 'code' in error) throw error;
        throw invalid();
      }
    },
  };
}
function open(bytes: Uint8Array): { font: Font; format: FontFormat } {
  if (bytes.byteLength > fontBytesLimit || bytes.byteLength < 12) throw invalid();
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const format = readFormat(buffer.readUInt32BE());
  try {
    const font = create(buffer);
    if (!('layout' in font) || !Number.isFinite(font.unitsPerEm) || font.unitsPerEm <= 0) throw invalid();
    void font.getGlyph(0).path;
    return { font, format };
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw invalid();
  }
}
type Runs = (line: string) => ReturnType<typeof runsOf>;

/** How wide a run is, in thousandths of the font size as `wrapText` counts, in the typefaces that draw it. */
function runWidth(runs: Runs) {
  return (text: string) => {
    if (!text) return 0;
    const parts = runs(text);
    return parts ? parts.reduce((sum, { font, text }) => sum + font.layout(text).advanceWidth * 1000 / font.unitsPerEm, 0)
      : defaultWidth(text);
  };
}

/** A line that stays as text is drawn in the default typeface, so it is broken again by that typeface's widths. */
function fit(runs: Runs, text: string, width: number) {
  return wrapText(text, width, runWidth(runs)).flatMap(line => runs(line) ? [line] : wrapText(line, width));
}

function draw(runs: Runs, lines: string[]): TextOutline {
  const found = lines.map(runs);
  const path = fontOutline.parse(joined(found));
  const asText = lines.flatMap((text, row) => found[row] ? [] : [{ row, text }]);
  return asText.length ? { path, lines: asText } : path;
}

function joined(lines: ReturnType<Runs>[]) {
  let size = 0;
  const parts = [];
  for (const [row, runs] of lines.entries()) {
    for (const part of lineGlyphs(runs ?? [], row)) {
      size += part.length;
      if (size > fontOutlineLimit) throw new Refusal('invalid_input', 'This text produces too many glyph outlines. Shorten the text layer.');
      parts.push(part);
    }
  }
  return parts.join('');
}

/** The pen is kept in ems, because typefaces divide an em into different numbers of units. */
function* lineGlyphs(runs: NonNullable<ReturnType<Runs>>, row: number) {
  let x = 0;
  for (const { font, text } of runs) {
    const pen = { x: x * font.unitsPerEm };
    yield* glyphs(font, { line: text, top: row * textLineHeight * font.unitsPerEm, pen });
    x = pen.x / font.unitsPerEm;
  }
}

function readFormat(signature: number): FontFormat {
  if (signature === 0x4f54544f) return 'otf';
  if (signature === 0x00010000 || signature === 0x74727565) return 'ttf';
  throw invalid();
}
