import type { Font, PathCommand } from 'fontkit';

const commands = { moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' };
export const round = (value: number) => Math.round(value * 100_000) / 100_000;
// Every kind of white space is set, and measured, as an ordinary space.
export const spaced = (text: string) => text.replace(/\s/g, ' ');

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
