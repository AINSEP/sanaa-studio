import { Refusal } from '@sanaa/contracts';
import type { PictureRect } from '@sanaa/deckcraft/contracts';
import { engineJson } from '@sanaa/craft/output';
import { z } from 'zod';
import type { EngineSession } from '../craft/document.js';

type Commands = Parameters<Parameters<EngineSession['run']>[0]>[0];
type Box = { x: number; y: number; w: number; h: number };

const points = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const inserted = z.object({ id: z.number() });
const presentation = z.object({ slideSize: z.tuple([z.number().positive(), z.number().positive()]) });
const slideShapes = z.object({ shapes: z.array(z.object({
  id: z.number(), box: points.optional(), placeholder: z.string().nullish(), text: z.string().nullish(),
})) });
const titles = new Set(['title', 'ctrTitle']);

/**
 * Put a staged picture on a slide (the current one unless `slide` is given), then place it with its proportions kept:
 * centred inside `rect`, or else centred on the slide, moved and shrunk only as far as needed to clear the title.
 */
export async function insertPicture(commands: Commands, picture: { path: string; name: string; slide?: number; rect?: PictureRect }) {
  const { path, name, slide, rect } = picture;
  const ask = async <T>(command: string, params: Record<string, unknown>, schema: z.ZodType<T>) =>
    engineJson(commands.redact(await commands.command({ command, params })), schema);
  if (slide !== undefined) await commands.command({ command: 'slide.go', params: { index: slide } });
  const { id } = await ask('insert.picture', { path, name }, inserted);
  const { shapes } = await ask('slide.inspect', {}, slideShapes);
  // The engine sizes a new picture from the file, so its box carries the true proportions.
  const size = shapes.find(shape => shape.id === id)?.box;
  if (!size || !size[2] || !size[3]) throw new Refusal('invalid_input', 'DeckCraft could not read the size of this picture.');
  const box = rect ? fit(size, toBox(rect), Infinity) : await clearOfTitle(size);
  await commands.command({ command: 'shape.setBounds', params: { ids: [id], ...box } });

  async function clearOfTitle(size: PictureRect) {
    const { slideSize: [width, height] } = await ask('document.inspect', {}, presentation);
    const whole = fit(size, { x: 0, y: 0, w: width, h: height }, 1);
    const title = shapes.find(shape => titles.has(shape.placeholder ?? '') && shape.text && shape.box)?.box;
    if (!title || !overlap(whole, toBox(title))) return whole;
    const fitted = areasAround(toBox(title), { width, height }).map(area => fit(size, area, 1));
    return fitted.sort((a, b) => b.w - a.w)[0] ?? whole;
  }
}

function toBox([x, y, w, h]: PictureRect): Box { return { x, y, w, h }; }

function fit([, , width, height]: PictureRect, area: Box, largest: number): Box {
  const scale = Math.min(area.w / width, area.h / height, largest);
  const w = width * scale;
  const h = height * scale;
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}

function overlap(a: Box, b: Box) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }

/** The free areas below, above, left and right of the title, inside a small margin. */
function areasAround(title: Box, slide: { width: number; height: number }): Box[] {
  const margin = Math.min(slide.width, slide.height) * 0.05;
  const gap = margin / 2;
  const wide = slide.width - 2 * margin;
  const tall = slide.height - 2 * margin;
  const below = title.y + title.h + gap;
  const right = title.x + title.w + gap;
  return [
    { x: margin, y: below, w: wide, h: slide.height - margin - below },
    { x: margin, y: margin, w: wide, h: title.y - gap - margin },
    { x: margin, y: margin, w: title.x - gap - margin, h: tall },
    { x: right, y: margin, w: slide.width - margin - right, h: tall },
  ].filter(area => area.w > 0 && area.h > 0);
}
