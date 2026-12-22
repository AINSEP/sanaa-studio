import { exactTime, projectFrameRate, Refusal, subtractTime, timeFraction, trackTimes, zeroTime,
  type ProjectDocument, type ProjectItem, type ProjectRange, type ProjectTrack, type RationalTime, type TimeFraction } from '@sanaa/contracts';
import { assertTimelineShape } from './shape.js';
import { add, compare, max, min, positive, projectPosition, rescale } from './time.js';

export type TimelineTarget = { track: number; item: number };
type EditInput = { document: ProjectDocument };
type Clip = Extract<ProjectItem, { kind: 'clip' }>;
type Gap = Extract<ProjectItem, { kind: 'gap' }>;
type TimedItem = ReturnType<typeof trackTimes>[number];
const node = { name: '', metadata: {}, markers: [] };

function checked(document: ProjectDocument, tracks: ProjectTrack[]): ProjectDocument {
  const next = { ...document, tracks };
  assertTimelineShape(next, document);
  return next;
}

function trackAt(document: ProjectDocument, index: number) {
  const track = document.tracks[index];
  if (!track) throw new Refusal('not_found', 'The project track does not exist.');
  return track;
}

function clipAt(document: ProjectDocument, target: TimelineTarget) {
  const track = trackAt(document, target.track);
  const timed = trackTimes(track.items)[target.item];
  if (timed?.item.kind !== 'clip') throw new Refusal('invalid_input', 'Choose a clip on the track.');
  return { ...timed, clip: timed.item, items: track.items, kind: track.kind };
}

function setItems(tracks: ProjectTrack[], index: number, items: ProjectItem[]) {
  return tracks.map((track, i) => i === index ? { ...track, items } : track);
}

function makeGap(duration: RationalTime, gap?: Gap): Gap {
  return { ...node, kind: 'gap', ...gap, range: { start: gap?.range.start ?? { value: 0, rate: duration.rate }, duration } };
}

function gapPart(time: TimeFraction, rate: number, existing?: Gap) {
  if (!positive(time)) return [];
  const duration = exactTime(time, { project: rate, own: existing?.range.duration.rate ?? rate });
  return duration.value > 0 ? [makeGap(duration, existing)] : [];
}

function insert(items: ProjectItem[], input: { at: TimeFraction; rate: number; clip: Clip }) {
  const { at, rate, clip } = input;
  const times = trackTimes(items);
  const end = times.at(-1)?.end ?? zeroTime;
  if (compare(at, end) >= 0) return [...items, ...gapPart(subtractTime(at, end), rate), clip];
  const index = times.findIndex(entry => compare(at, entry.end) < 0);
  const first = times[index];
  if (first?.item.kind !== 'gap') throw occupied();
  const until = add(at, timeFraction(clip.range.duration));
  const lastIndex = compare(until, end) > 0 ? times.length - 1 : times.findIndex(entry => compare(until, entry.end) <= 0);
  const last = times[lastIndex];
  if (last?.item.kind !== 'gap' || times.slice(index, lastIndex).some(entry => entry.item.kind !== 'gap')) throw occupied();
  return [...items.slice(0, index), ...gapPart(subtractTime(at, first.start), rate, first.item),
    clip, ...gapPart(subtractTime(last.end, until), rate, last.item), ...items.slice(lastIndex + 1)];
}

function occupied() { return new Refusal('invalid_input', 'The clip needs enough empty space on the destination track.'); }

function checkSource({ start, duration }: ProjectRange, available: ProjectRange | null) {
  const source = timeFraction(start);
  if (start.value < 0) throw new Refusal('invalid_input', 'The source start must be nonnegative.');
  if (!available) return;
  const first = timeFraction(available.start);
  const end = add(first, timeFraction(available.duration));
  if (compare(source, first) < 0 || compare(add(source, timeFraction(duration)), end) > 0) {
    throw new Refusal('invalid_input', 'The source range must be within the available media.');
  }
}

export function addClip(input: EditInput & {
  track: number; at: RationalTime; assetId: string; sourceStart: RationalTime; duration: RationalTime;
  media?: { name: string; availableRange: ProjectRange | null };
}): ProjectDocument {
  const { document, track, assetId, media } = input;
  const lane = trackAt(document, track);
  const rate = projectFrameRate(document);
  const range = { start: rescale(input.sourceStart, rate), duration: rescale(input.duration, rate) };
  const availableRange = media?.availableRange ?? null;
  checkSource(range, availableRange);
  if (range.duration.value <= 0) throw new Refusal('invalid_input', 'A clip needs at least one frame.');
  const name = media?.name ?? '';
  const clip: Clip = { ...node, name, kind: 'clip', range, metadata: { sanaa: { assetId } },
    reference: { key: 'DEFAULT_MEDIA', name, targetUrl: null, availableRange, metadata: {} } };
  const items = insert(lane.items, { at: projectPosition(input.at, rate), rate, clip });
  return checked(document, setItems(document.tracks, track, items));
}

export function moveClip({ document, from, to }: EditInput & { from: TimelineTarget; to: { track: number; at: RationalTime } }): ProjectDocument {
  const { clip, items, kind, start } = clipAt(document, from);
  if (trackAt(document, to.track).kind !== kind) throw new Refusal('invalid_input', 'Move clips to a track of the same kind.');
  const rate = projectFrameRate(document);
  const at = projectPosition(to.at, rate);
  if (from.track === to.track && compare(at, start) === 0) return checked(document, document.tracks);
  const source = items.with(from.item, makeGap(clip.range.duration));
  const tracks = setItems(document.tracks, from.track, source);
  const target = insert(trackAt({ ...document, tracks }, to.track).items, { at, rate, clip });
  return checked(document, setItems(tracks, to.track, target));
}

function resized(clip: Clip, window: { offset: TimeFraction; length: TimeFraction }, rate: number): Clip {
  const { offset, length } = window;
  const start = compare(offset, zeroTime) === 0 ? clip.range.start :
    exactTime(add(timeFraction(clip.range.start), offset), { project: rate, own: clip.range.start.rate });
  const duration = exactTime(length, { project: rate, own: clip.range.duration.rate });
  if (duration.value <= 0) throw new Refusal('invalid_input', 'A clip needs at least one frame.');
  const range = { start, duration };
  checkSource(range, clip.reference.availableRange);
  return { ...clip, range };
}

function trimWindow(entry: TimedItem, edge: 'start' | 'end', at: TimeFraction) {
  const start = edge === 'start' ? at : entry.start;
  const end = edge === 'end' ? at : entry.end;
  return { offset: subtractTime(start, entry.start), length: subtractTime(end, start) };
}

function edgeGaps(items: ProjectItem[], start: number, step: number): Gap[] {
  const gaps: Gap[] = [];
  let entry = items[start];
  let index = start;
  while (entry?.kind === 'gap') {
    gaps.push(entry);
    index += step;
    entry = items[index];
  }
  return gaps;
}

function consumeGaps(gaps: Gap[], needed: TimeFraction, rate: number): Gap[] {
  const kept: Gap[] = [];
  let left = needed;
  for (const gap of gaps) {
    const length = timeFraction(gap.range.duration);
    if (!positive(left)) {
      kept.push(gap);
    } else if (compare(left, length) < 0) {
      kept.push(...gapPart(subtractTime(length, left), rate, gap));
      left = zeroTime;
    } else {
      left = subtractTime(left, length);
    }
  }
  return kept;
}

type TrimItems = { items: ProjectItem[]; index: number; edge: 'start' | 'end'; delta: TimeFraction; clip: Clip; rate: number };

function trimItems(input: TrimItems) {
  return compare(input.delta, zeroTime) >= 0 ? shrinkClip(input) : extendClip(input);
}

function shrinkClip({ items, index, edge, delta, clip, rate }: TrimItems) {
  const neighbor = index + (edge === 'start' ? -1 : 1);
  const adjacent = items[neighbor];
  const gap = adjacent?.kind === 'gap' ? adjacent : undefined;
  const remaining = add(delta, gap ? timeFraction(gap.range.duration) : zeroTime);
  const pieces = gapPart(remaining, rate, gap);
  const replacement = edge === 'start' ? [...pieces, clip] : [clip, ...pieces];
  const first = gap ? Math.min(neighbor, index) : index;
  return items.toSpliced(first, gap ? 2 : 1, ...replacement);
}

function extendClip({ items, index, edge, delta, clip, rate }: TrimItems) {
  const step = edge === 'start' ? -1 : 1;
  const gaps = edgeGaps(items, index + step, step);
  const available = gaps.reduce((total, entry) => add(total, timeFraction(entry.range.duration)), zeroTime);
  const remaining = add(delta, available);
  if (compare(remaining, zeroTime) < 0) throw new Refusal('invalid_input', 'There is not enough adjacent gap to extend the clip.');
  const kept = consumeGaps(gaps, subtractTime(zeroTime, delta), rate);
  const first = edge === 'start' ? index - gaps.length : index;
  const last = edge === 'start' ? index + 1 : index + gaps.length + 1;
  const before = edge === 'start' ? [...kept].reverse() : [];
  const after = edge === 'start' ? [] : kept;
  return [...items.slice(0, first), ...before, clip, ...after, ...items.slice(last)];
}

export function trimClip(input: EditInput & TimelineTarget & { edge: 'start' | 'end'; at: RationalTime }): ProjectDocument {
  const { document, edge, track, item: index } = input;
  const entry = clipAt(document, input);
  const rate = projectFrameRate(document);
  const at = projectPosition(input.at, rate);
  const bound = edge === 'start' ? entry.start : entry.end;
  if (compare(at, bound) === 0) return checked(document, document.tracks);
  const delta = edge === 'start' ? subtractTime(at, bound) : subtractTime(bound, at);
  const clip = resized(entry.clip, trimWindow(entry, edge, at), rate);
  const items = trimItems({ items: entry.items, index, edge, delta, clip, rate });
  return checked(document, setItems(document.tracks, track, items));
}

export function splitClip(input: EditInput & TimelineTarget & { at: RationalTime }): ProjectDocument {
  const { document, track, item } = input;
  const entry = clipAt(document, input);
  const rate = projectFrameRate(document);
  const at = projectPosition(input.at, rate);
  if (compare(at, min(entry.start, entry.end)) <= 0 || compare(at, max(entry.start, entry.end)) >= 0) {
    throw new Refusal('invalid_input', 'Split strictly inside the clip.');
  }
  const left = resized(entry.clip, trimWindow(entry, 'end', at), rate);
  const right = resized(entry.clip, trimWindow(entry, 'start', at), rate);
  return checked(document, setItems(document.tracks, track, entry.items.toSpliced(item, 1, left, right)));
}

export function deleteClip(input: EditInput & TimelineTarget & { mode: 'ripple' | 'gap' }): ProjectDocument {
  const { document, track, item, mode } = input;
  const { items, clip } = clipAt(document, input);
  const next = mode === 'ripple' ? items.toSpliced(item, 1) : items.with(item, makeGap(clip.range.duration));
  return checked(document, setItems(document.tracks, track, next));
}

export function addTrack({ document, kind, at = document.tracks.length }: EditInput & { kind: ProjectTrack['kind']; at?: number }): ProjectDocument {
  if (at > document.tracks.length) throw new Refusal('invalid_input', 'Choose a track index within the project.');
  return checked(document, document.tracks.toSpliced(at, 0, { ...node, kind, items: [] }));
}

export function removeTrack({ document, track }: EditInput & { track: number }): ProjectDocument {
  trackAt(document, track);
  return checked(document, document.tracks.toSpliced(track, 1));
}
