import { create, type Font, type PathCommand } from 'fontkit';
import { fontBytesLimit, fontOutline, hardLines, label, Refusal, textLineHeight, wrapText, type FontFormat } from '@sanaa/contracts';

const invalid = () => new Refusal('invalid_input', 'Choose a readable TrueType (.ttf) or OpenType (.otf) font.');
const commands = { moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' };
const round = (value: number) => Math.round(value * 100_000) / 100_000;

export function createOpenTypeEngine() {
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
        return draw(font, width === undefined ? hardLines(text) : wrapText(text, width, runWidth(font)));
      }
      catch (error) {
        if (error instanceof Refusal) throw error;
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
/** How wide a run is in this typeface, in thousandths of the font size, as `wrapText` counts. */
function runWidth(font: Font) {
  return (run: string) => run ? font.layout(spaced(run)).advanceWidth * 1000 / font.unitsPerEm : 0;
}
// Every kind of white space is set, and measured, as an ordinary space.
const spaced = (text: string) => text.replace(/\s/g, ' ');

function draw(font: Font, lines: string[]) {
  let size = 0;
  const parts = [];
  for (const [index, line] of lines.entries()) {
    for (const part of glyphs(font, { line, top: index * textLineHeight * font.unitsPerEm, pen: { x: 0 } })) {
      size += part.length;
      if (size > 300_000) throw new Refusal('invalid_input', 'This text produces too many glyph outlines. Shorten the text layer.');
      parts.push(part);
    }
  }
  return fontOutline.parse(parts.join(''));
}

/** Path data for one line, in ems. `pen.x` is where it starts, in font units, and is left where it ends. */
export function* glyphs(font: Font, { line, top, pen }: { line: string; top: number; pen: { x: number } }) {
  const run = font.layout(spaced(line));
  for (const [index, position] of run.positions.entries()) {
    const paths = run.glyphs[index]?.path.commands ?? [];
    yield shape(paths, { em: font.unitsPerEm, x: pen.x + position.xOffset, y: position.yOffset - top });
    pen.x += position.xAdvance;
  }
}

function shape(path: PathCommand[], input: { em: number; x: number; y: number }) {
  // Offset each cached glyph without mutating its Fontkit path. SVG points down, unlike OpenType.
  return path.map(item => commands[item.command] + item.args.map((value, i) =>
    i % 2 ? round(-(value + input.y) / input.em) : round((value + input.x) / input.em)).join(' ')).join('');
}

function readFormat(signature: number): FontFormat {
  if (signature === 0x4f54544f) return 'otf';
  if (signature === 0x00010000 || signature === 0x74727565) return 'ttf';
  throw invalid();
}
