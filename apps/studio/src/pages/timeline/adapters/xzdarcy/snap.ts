import { compareTime, framesAtOrBefore, timeFraction } from '@sanaa/contracts';
import type { TimelineModel } from '../../port.js';

export function snapTime(model: TimelineModel, value: number, options: { radius: number; exclude?: string; playhead?: boolean }) {
  const { rate } = model;
  const candidates = model.tracks.flatMap(track => track.items.flatMap(item =>
    item.kind === 'clip' && item.key !== options.exclude ? [item.start, item.end] : []));
  if (options.playhead !== false) candidates.unshift(timeFraction(model.playhead));
  let nearest = Math.max(0, Math.round(value));
  let distance = options.radius;
  for (const edge of candidates) {
    const frame = framesAtOrBefore(edge, rate);
    const delta = Math.abs(frame - value);
    if (delta >= distance || compareTime(edge, timeFraction({ value: frame, rate })) !== 0) continue;
    distance = delta;
    nearest = frame;
  }
  return { value: nearest, rate };
}
