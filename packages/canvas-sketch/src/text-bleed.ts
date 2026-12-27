import { textLayout, textLineHeight, wrapText, type TextOutline } from '@sanaa/contracts';

type Box = { width: number; height: number };

/** The least and most of path data in ems, which is x and y pairs from the start of the first baseline. */
function reach(outline: string) {
  const numbers = outline.match(/-?\d*\.?\d+(?:e-?\d+)?/g)?.map(Number) ?? [];
  let left = 0, right = 0, top = 0, bottom = 0;
  for (let at = 0; at < numbers.length; at += 2) {
    const x = numbers[at]!, y = numbers[at + 1]!;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  return { left, right, top, bottom };
}

/**
 * The same for text the browser sets, counted as `wrapText` broke it. Only Latin letter widths are known there, so
 * other scripts get one size of spare room at each side.
 */
function estimate(text: string, width: number) {
  const spare = /[^\s -\u024F]/.test(text) ? 1 : 0;
  const bottom = (wrapText(text, width).length - 1) * textLineHeight + 0.25;
  return { left: -spare, right: width + spare, top: -1, bottom };
}

/** The path, and room for each line left as text. */
function mixed({ path, lines }: Exclude<TextOutline, string>, width: number) {
  const whole = reach(path);
  for (const { row, text } of lines) {
    const { left, right, top, bottom } = estimate(text, width);
    const down = row * textLineHeight;
    whole.left = Math.min(whole.left, left); whole.right = Math.max(whole.right, right);
    whole.top = Math.min(whole.top, down + top); whole.bottom = Math.max(whole.bottom, down + bottom);
  }
  return whole;
}

/**
 * How far a text layer paints past its box, the same on both sides of each direction. Text that stays inside gets
 * none, so its picture is exactly the size of its box.
 */
export function textBleed(content: { text: string; fontSize?: number }, box: Box, outline?: TextOutline | null) {
  const { size, width } = textLayout(box, content.fontSize);
  const ems = !outline ? estimate(content.text, width)
    : typeof outline === 'string' ? reach(outline) : mixed(outline, width);
  return {
    x: Math.ceil(Math.max(0, -ems.left * size, ems.right * size - box.width)),
    y: Math.ceil(Math.max(0, -(ems.top + 1) * size, (ems.bottom + 1) * size - box.height)),
  };
}
