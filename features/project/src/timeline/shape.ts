import { studioLimits } from '@sanaa/contracts';
import { compareTime, linkedAsset, projectDocument, projectFrameRate, Refusal, timeFraction, trackTimes,
  type ProjectDocument, type ProjectItem } from '@sanaa/contracts';

export function assertTimelineShape(document: ProjectDocument) {
  if (!projectDocument.safeParse(document).success) throw new Refusal('invalid_input', 'The timeline exceeds the project format limits.');
  const videos = document.tracks.filter(track => track.kind === 'Video');
  if (videos.length > 1) throw new Refusal('invalid_input', 'Render supports only one Video track.');
  const items = document.tracks.flatMap(track => track.items);
  if (items.length > studioLimits.renderSegments) throw new Refusal('invalid_input', 'Render supports at most ' + studioLimits.renderSegments + ' segments.');
  const ids = new Set(items.flatMap(item => item.kind === 'clip' ? linkedAsset(item.metadata) ?? [] : []));
  if (ids.size > studioLimits.renderInputs) throw new Refusal('invalid_input', 'Render supports at most ' + studioLimits.renderInputs + ' distinct input assets.');
  items.forEach(assertSegment);
  assertDuration(document);
}

function assertDuration(document: ProjectDocument) {
  const rate = projectFrameRate(document);
  if (rate > 120) throw new Refusal('invalid_input', 'Render supports at most 120 frames per second.');
  const limit = timeFraction({ value: 1e12, rate });
  for (const track of document.tracks) {
    const end = trackTimes(track.items).at(-1)?.end;
    if (end && compareTime(end, limit) > 0) throw new Refusal('invalid_input', 'The timeline exceeds the supported render duration.');
  }
}

function assertSegment(item: ProjectItem) {
  if (item.range.duration.value <= 0) throw new Refusal('invalid_input', 'Each segment needs a positive duration.');
  if (item.kind === 'clip' && item.range.start.value < 0) {
    throw new Refusal('invalid_input', 'The source range must be within the linked asset duration.');
  }
}

export function clipAsset(item: ProjectItem) {
  const asset = linkedAsset(item.metadata);
  if (asset === undefined) throw new Refusal('invalid_input', 'Link every clip to a Library asset before rendering.');
  return asset;
}

export function assertRenderable(document: ProjectDocument, durations?: ReadonlyMap<string, number>) {
  assertTimelineShape(document);
  for (const item of document.tracks.flatMap(track => track.items)) {
    if (item.kind === 'gap') continue;
    const { start, duration } = item.range;
    const asset = clipAsset(item);
    const limit = durations?.get(asset);
    const endMs = 1000 * (start.value / start.rate + duration.value / duration.rate);
    if (limit !== undefined && endMs > limit + 0.5) {
      throw new Refusal('invalid_input', 'The source range must be within the linked asset duration.');
    }
  }
}
