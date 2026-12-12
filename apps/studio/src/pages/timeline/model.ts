import { addTime, captionTrack, compareTime, framesAtOrBefore, frameValue, linkedAsset, projectCaptionData, projectFrameRate,
  subtractTime, timeFraction, trackTimes, zeroTime, type ProjectDocument, type ProjectItem, type RationalTime, type TimeFraction } from '@sanaa/contracts';
import type { TimelineItem, TimelineModel } from './port.js';

export function timelineModel(document: ProjectDocument, state: Pick<TimelineModel, 'selected' | 'playhead'>): TimelineModel {
  const rate = projectFrameRate(document);
  const tracks = document.tracks.map((track, index) => ({
    index, kind: track.kind, name: track.name, items: trackTimes(track.items).map(({ item, start, end }, i): TimelineItem => ({
      key: index + ':' + i, track: index, item: i, name: item.name, kind: item.kind,
      start, duration: item.range.duration, end,
      assetId: item.kind === 'clip' ? linkedAsset(item.metadata) : undefined,
    })),
  }));
  const duration = tracks.reduce((longest, track) => {
    const end = track.items.at(-1)?.end ?? zeroTime;
    return compareTime(end, longest) > 0 ? end : longest;
  }, zeroTime);
  const captions = captionTrack.safeParse(projectCaptionData(document.metadata));
  return { ...state, tracks, rate, duration, captionCount: captions.data?.cues.length ?? 0,
    playhead: timelinePlayhead({ duration, rate }, state.playhead) };
}

export function timelinePlayhead({ duration, rate }: Pick<TimelineModel, 'duration' | 'rate'>, at: RationalTime): RationalTime {
  const value = at.rate === rate ? at.value : frameValue(timeFraction(at), rate);
  return { value: Math.min(framesAtOrBefore(duration, rate), value), rate };
}

export function nearestFrame(time: TimeFraction, rate: number): RationalTime {
  return { value: framesAtOrBefore(addTime(time, timeFraction({ value: 0.5, rate })), rate), rate };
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

function contains(item: TimelineItem, at: TimeFraction) {
  return compareTime(item.start, at) <= 0 && compareTime(at, item.end) < 0;
}

export function previewPosition(input: { item: ProjectItem; start: TimeFraction; at: RationalTime }) {
  const offset = subtractTime(timeFraction(input.at), input.start);
  return frameValue(addTime(timeFraction(input.item.range.start), offset), 1000);
}
