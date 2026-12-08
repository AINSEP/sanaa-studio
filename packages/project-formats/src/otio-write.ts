import { projectNode, type ProjectDocument, type ProjectItem, type ProjectRange, type RationalTime } from '@sanaa/contracts';
import type { z } from 'zod';

const tick = (time: RationalTime) => ({ OTIO_SCHEMA: 'RationalTime.1', ...time });
const interval = ({ start, duration }: ProjectRange) =>
  ({ OTIO_SCHEMA: 'TimeRange.1', start_time: tick(start), duration: tick(duration) });

function node(value: z.output<typeof projectNode>) {
  return { name: value.name, metadata: value.metadata, effects: [], enabled: true,
    markers: value.markers.map(mark => ({ OTIO_SCHEMA: 'Marker.2', name: mark.name, color: mark.color,
      metadata: mark.metadata, marked_range: interval(mark.range) })) };
}

export function encodeTimeline(doc: ProjectDocument) {
  return {
    OTIO_SCHEMA: 'Timeline.1', name: doc.name, metadata: doc.metadata, global_start_time: doc.globalStart && tick(doc.globalStart),
    tracks: { OTIO_SCHEMA: 'Stack.1', ...node(doc.stack), source_range: null, children: doc.tracks.map(lane =>
      ({ OTIO_SCHEMA: 'Track.1', ...node(lane), kind: lane.kind, source_range: null, children: lane.items.map(encodeItem) })) },
  };
}

function encodeItem(item: ProjectItem) {
  const common = { ...node(item), source_range: interval(item.range) };
  if (item.kind === 'gap') return { OTIO_SCHEMA: 'Gap.1', ...common };
  const ref = item.reference;
  const media = { name: ref.name, metadata: ref.metadata, available_range: ref.availableRange && interval(ref.availableRange), available_image_bounds: null };
  const payload = ref.targetUrl === null ? { ...media, OTIO_SCHEMA: 'MissingReference.1' } :
    { ...media, OTIO_SCHEMA: 'ExternalReference.1', target_url: ref.targetUrl };
  return { OTIO_SCHEMA: 'Clip.2', ...common, active_media_reference_key: ref.key, media_references: { [ref.key]: payload } };
}
