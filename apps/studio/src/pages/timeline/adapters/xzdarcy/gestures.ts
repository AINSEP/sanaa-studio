import { compareTime, subtractTime, timeFraction } from '@sanaa/contracts';
import { timelineItem } from '../../model.js';
import type { TimelineIntent, TimelineModel, TimelineSource } from '../../port.js';
import { snapTime } from './snap.js';

export const scaleWidth = 96;
export const startLeft = 16;
type Drag = { start: number; track: number } | { start: number; end: number; dir: 'left' | 'right' };

export function dragIntent(model: TimelineModel, { key, scale }: { key: string; scale: number }, drag: Drag): TimelineIntent | undefined {
  const clip = timelineItem(model, key);
  if (!clip) return;
  const edge = 'dir' in drag && drag.dir === 'right' ? 'end' : 'start';
  const value = 'end' in drag && edge === 'end' ? drag.end : drag.start;
  const at = snapTime(model, value, { radius: scale / scaleWidth * 6, exclude: key });
  const changed = compareTime(clip[edge], timeFraction(at)) !== 0;
  if ('track' in drag) {
    if (changed || clip.track !== drag.track) return { kind: 'move', key, toTrack: drag.track, at };
  } else if (changed) return { kind: 'trim', key, edge, at };
}

export function dropIntent(model: TimelineModel, source: TimelineSource, { track, scale, offset }: { track: number; scale: number; offset: number }): TimelineIntent {
  const value = (offset - startLeft) * scale / scaleWidth;
  const at = snapTime(model, value, { radius: scale / scaleWidth * 6 });
  return { kind: 'add', track, at, ...source };
}

export function keyIntent(model: TimelineModel, pressed: string) {
  const key = model.selected;
  const clip = timelineItem(model, key);
  if (key && clip) return shortcutIntent(pressed, { key, model, clip });
}

function shortcutIntent(key: string, { key: clip, model, clip: item }: {
  key: string; model: TimelineModel; clip: NonNullable<ReturnType<typeof timelineItem>>;
}): TimelineIntent | undefined {
  const at = model.playhead;
  if (key === 'Delete' || key === 'Backspace') return { kind: 'delete', key: clip, mode: 'gap' };
  if (key.toLowerCase() === 's') return { kind: 'split', key: clip, at };
  if (key.toLowerCase() === 't') {
    const time = timeFraction(at);
    const edge = compareTime(subtractTime(time, item.start), subtractTime(item.end, time)) < 0 ? 'start' : 'end';
    return { kind: 'trim', key: clip, edge, at };
  }
}
