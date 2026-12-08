import type { ProjectItem, ProjectTrack, RationalTime } from '@sanaa/contracts';

export function milliseconds(time: RationalTime) {
  return time.value / time.rate * 1000;
}

export type TimelineClip = { item: ProjectItem; key: string; start: number; end: number };
export type TimelineLane = { track: ProjectTrack; items: TimelineClip[]; end: number };

export function timelineLayout(tracks: ProjectTrack[]): { lanes: TimelineLane[]; end: number } {
  const lanes = tracks.map((track, lane): TimelineLane => {
    let end = 0;
    const items = track.items.map((item: ProjectItem, index): TimelineClip => {
      const start = end;
      end += milliseconds(item.range.duration);
      return { item, key: lane + ':' + index, start, end };
    });
    return { track, items, end };
  });
  return { lanes, end: Math.max(0, ...lanes.map(lane => lane.end)) };
}

export function clipBounds(item: ProjectItem) {
  const start = milliseconds(item.range.start);
  return { start: Math.max(0, start), end: Math.max(0, start + milliseconds(item.range.duration)) };
}

export function seconds(ms: number) {
  return (ms / 1000).toFixed(2) + ' s';
}
