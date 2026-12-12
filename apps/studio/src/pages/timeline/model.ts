import { addTime, captionTrack, compareTime, frameValue, linkedAsset, projectCaptionData, projectFrameRate,
  subtractTime, timeFraction, trackTimes, type ProjectDocument, type ProjectItem, type RationalTime } from '@sanaa/contracts';
import type { TimelineItem, TimelineModel } from './port.js';

export function timelineModel(document: ProjectDocument, state: Pick<TimelineModel, 'selected' | 'playhead'>): TimelineModel {
  const rate = projectFrameRate(document);
  const tracks = document.tracks.map((track, index) => ({
    index, kind: track.kind, name: track.name, items: trackTimes(track.items).map(({ item, start, end }, i): TimelineItem => ({
      key: index + ':' + i, track: index, item: i, name: item.name, kind: item.kind,
      start: { value: frameValue(start, rate), rate }, duration: item.range.duration, end: { value: frameValue(end, rate), rate },
      assetId: item.kind === 'clip' ? linkedAsset(item.metadata) : undefined,
    })),
  }));
  const duration = { value: Math.max(0, ...tracks.map(track => track.items.at(-1)?.end.value ?? 0)), rate };
  const captions = captionTrack.safeParse(projectCaptionData(document.metadata));
  return { ...state, tracks, rate, duration, captionCount: captions.data?.cues.length ?? 0,
    playhead: { value: Math.min(Math.floor(duration.value), frameValue(timeFraction(state.playhead), rate)), rate } };
}

export function snapTime(model: TimelineModel, value: number, options: { radius: number; exclude?: string; playhead?: boolean }) {
  const candidates = model.tracks.flatMap(track => track.items.flatMap(item =>
    item.kind === 'clip' && item.key !== options.exclude ? [item.start.value, item.end.value] : []));
  if (options.playhead !== false) candidates.unshift(model.playhead.value);
  let nearest = Math.max(0, Math.round(value));
  let distance = options.radius;
  for (const edge of candidates) {
    const frame = Math.round(edge);
    const delta = Math.abs(frame - value);
    if (Math.abs(frame - edge) > 1e-6 || delta >= distance) continue;
    distance = delta;
    nearest = frame;
  }
  return { value: nearest, rate: model.rate };
}

export function timelineItem(model: TimelineModel, key?: string) {
  return model.tracks.flatMap(track => track.items).find(item => item.key === key && item.kind === 'clip');
}

export function clipAtPlayhead(model: TimelineModel) {
  const at = timeFraction(model.playhead);
  const clips = model.tracks.flatMap(track => track.items
    .filter(item => item.assetId && contains(item, at)).map(item => ({ item, kind: track.kind })));
  return clips.find(clip => clip.kind === 'Video')?.item ?? clips[0]?.item;
}

function contains(item: TimelineItem, at: ReturnType<typeof timeFraction>) {
  return compareTime(timeFraction(item.start), at) <= 0 && compareTime(at, timeFraction(item.end)) < 0;
}

export function previewPosition(input: { item: ProjectItem; start: RationalTime; at: RationalTime }) {
  const offset = subtractTime(timeFraction(input.at), timeFraction(input.start));
  return frameValue(addTime(timeFraction(input.item.range.start), offset), 1000);
}
