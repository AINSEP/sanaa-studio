import { frameValue, projectFrameRate, Refusal, trackTimes, zeroTime, type ProjectDocument, type ProjectItem, type RenderSegment } from '@sanaa/contracts';
import type { CaptionAudioPlan } from '../ports.js';
import { assertRenderable, clipAsset } from '../timeline/shape.js';

export function sequence(items: ProjectItem[], rate: number) {
  const times = trackTimes(items);
  const segments = times.map(({ item, start: at }): RenderSegment => {
    const start = { value: frameValue(at, rate), rate };
    const { duration } = item.range;
    if (item.kind === 'gap') return { kind: 'gap', start, duration };
    return { kind: 'clip', assetId: clipAsset(item), sourceStart: item.range.start, start, duration };
  });
  return { value: frameValue(times.at(-1)?.end ?? zeroTime, rate), segments };
}

export function audioTracks(document: ProjectDocument) {
  return document.tracks.filter(track => track.kind === 'Audio' && track.items.length > 0);
}

export function captionAudioPlan(document: ProjectDocument): CaptionAudioPlan {
  const tracks = audioTracks(document);
  if (!tracks.some(track => track.items.some(item => item.kind === 'clip'))) {
    throw new Refusal('invalid_input', 'Add a clip with sound to an Audio track before writing captions.');
  }
  assertRenderable({ ...document, tracks });
  const rate = projectFrameRate(document);
  const sound = tracks.map(track => sequence(track.items, rate));
  const value = Math.max(...sound.map(track => track.value));
  if (value <= 0) throw new Refusal('invalid_input', 'The Audio tracks are too short to write captions.');
  return { duration: { rate, value }, audio: sound.map(track => track.segments) };
}
