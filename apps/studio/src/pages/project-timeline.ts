import type { ProjectItem, RationalTime } from '@sanaa/contracts';

export function milliseconds(time: RationalTime) {
  return time.value / time.rate * 1000;
}

export function clipBounds(item: ProjectItem) {
  const start = milliseconds(item.range.start);
  return { start: Math.max(0, start), end: Math.max(0, start + milliseconds(item.range.duration)) };
}

export function seconds(ms: number) {
  return (ms / 1000).toFixed(2) + ' s';
}
