import { studioLimits } from '@sanaa/contracts';
import { compareTime, linkedAsset, projectDocument, projectFrameRate, Refusal, timeFraction, trackTimes,
  type ProjectDocument, type ProjectItem } from '@sanaa/contracts';

/** `before` is the saved document an edit starts from: the edit may keep its excess or lower it, never raise it. */
export function assertTimelineShape(document: ProjectDocument, before?: ProjectDocument) {
  if (!projectDocument.safeParse(document).success) throw new Refusal('invalid_input', 'The timeline exceeds the project format limits.');
  const allowed = before ? excesses(before) : [];
  excesses(document).forEach(({ amount, message }, rule) => {
    if (amount > (allowed[rule]?.amount ?? 0)) throw new Refusal('invalid_input', message);
  });
  assertDuration(document, before);
}

/** How far the document is past each countable render limit, in a fixed rule order. */
function excesses(document: ProjectDocument) {
  const videos = document.tracks.filter(track => track.kind === 'Video').length;
  const items = document.tracks.flatMap(track => track.items);
  const ids = new Set(items.flatMap(item => item.kind === 'clip' ? linkedAsset(item.metadata) ?? [] : []));
  const past = (count: number, limit: number) => Math.max(0, count - limit);
  return [
    { amount: past(videos, 1), message: 'Render supports only one Video track.' },
    { amount: past(items.length, studioLimits.renderSegments), message: 'Render supports at most ' + studioLimits.renderSegments + ' segments.' },
    { amount: past(ids.size, studioLimits.renderInputs), message: 'Render supports at most ' + studioLimits.renderInputs + ' distinct input assets.' },
    { amount: items.filter(item => item.range.duration.value <= 0).length, message: 'Each segment needs a positive duration.' },
    { amount: items.filter(item => item.kind === 'clip' && item.range.start.value < 0).length,
      message: 'The source range must be within the linked asset duration.' },
  ];
}

function assertDuration(document: ProjectDocument, before?: ProjectDocument) {
  const rate = projectFrameRate(document);
  if (rate > 1000 && !(before && projectFrameRate(before) >= rate)) {
    throw new Refusal('invalid_input', 'Render supports at most 1000 frames per second.');
  }
  const limit = timeFraction({ value: 1e12, rate });
  const prior = before ? trackEnds(before) : [];
  for (const end of trackEnds(document)) {
    if (compareTime(end, limit) > 0 && !prior.some(old => compareTime(old, end) >= 0)) {
      throw new Refusal('invalid_input', 'The timeline exceeds the supported render duration.');
    }
  }
}

function trackEnds(document: ProjectDocument) {
  return document.tracks.flatMap(track => trackTimes(track.items).at(-1)?.end ?? []);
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
