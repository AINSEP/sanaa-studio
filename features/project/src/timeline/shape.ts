import { linkedAsset, Refusal, type ProjectDocument, type ProjectItem } from '@sanaa/contracts';

export function assertTimelineShape(document: ProjectDocument) {
  const videos = document.tracks.filter(track => track.kind === 'Video');
  if (videos.length > 1) throw new Refusal('invalid_input', 'Render supports only one Video track.');
  const items = document.tracks.flatMap(track => track.items);
  if (items.length > 500) throw new Refusal('invalid_input', 'Render supports at most 500 segments.');
  const ids = new Set(items.flatMap(item => item.kind === 'clip' ? [clipAsset(item)] : []));
  if (ids.size > 100) throw new Refusal('invalid_input', 'Render supports at most 100 distinct input assets.');
}

export function clipAsset(item: ProjectItem) {
  const asset = linkedAsset(item.metadata);
  if (asset === undefined) throw new Refusal('invalid_input', 'Link every clip to a Library asset before rendering.');
  return asset;
}

export function assertRenderable(document: ProjectDocument, durations?: ReadonlyMap<string, number>) {
  assertTimelineShape(document);
  for (const item of document.tracks.flatMap(track => track.items)) {
    const { start, duration } = item.range;
    if (duration.value <= 0) throw new Refusal('invalid_input', 'Each segment needs a positive duration.');
    if (item.kind === 'gap') continue;
    const limit = durations?.get(clipAsset(item));
    const endMs = 1000 * (start.value / start.rate + duration.value / duration.rate);
    if (start.value < 0 || (limit !== undefined && endMs > limit + 0.5)) {
      throw new Refusal('invalid_input', 'The source range must be within the linked asset duration.');
    }
  }
}
