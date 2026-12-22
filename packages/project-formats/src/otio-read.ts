import { studioLimits } from '@sanaa/contracts';
import { z } from 'zod';
import { projectMetadata, projectName, Refusal, type ProjectDocument, type ProjectItem, type ProjectTrack } from '@sanaa/contracts';

const tagged = <Tag extends string>(tag: Tag) => z.object({ OTIO_SCHEMA: z.literal(tag) });
const time = tagged('RationalTime.1').extend({ value: z.number(), rate: z.number().positive() });
const range = tagged('TimeRange.1').extend({ start_time: time, duration: time });
const named = z.object({ name: projectName, metadata: projectMetadata });
const marker = tagged('Marker.2').extend({ ...named.shape, marked_range: range, color: z.string().max(24) });
const item = named.extend({ markers: z.array(marker).max(studioLimits.projectMarkers), enabled: z.literal(true).optional(), effects: z.tuple([]) });
const container = item.extend({ source_range: z.null(), children: z.array(z.unknown()) });
const timeline = tagged('Timeline.1').extend({ ...named.shape, tracks: z.unknown(), global_start_time: time.nullable() });
const stack = container.extend(tagged('Stack.1').shape);
const track = container.extend({ ...tagged('Track.1').shape, kind: z.enum(['Video', 'Audio']) });
const gap = item.extend({ ...tagged('Gap.1').shape, source_range: range });
const clip = item.extend({
  ...tagged('Clip.2').shape, source_range: range, active_media_reference_key: z.string().min(1).max(120),
  media_references: z.record(z.string(), z.unknown()),
});
const reference = named.extend({ available_range: range.nullable(), available_image_bounds: z.null().optional() });
const external = reference.extend({ ...tagged('ExternalReference.1').shape, target_url: z.string().max(2048) });
const missing = reference.extend(tagged('MissingReference.1').shape);
const source = z.discriminatedUnion('OTIO_SCHEMA', [external, missing]);
const element = z.discriminatedUnion('OTIO_SCHEMA', [gap, clip]);

const tick = ({ value, rate }: z.output<typeof time>) => ({ value, rate });
const interval = ({ start_time, duration }: z.output<typeof range>) => ({ start: tick(start_time), duration: tick(duration) });

function decodeNode(value: z.output<typeof item>) {
  return { name: value.name, metadata: value.metadata, markers: value.markers.map(mark => ({
    name: mark.name, metadata: mark.metadata, color: mark.color, range: interval(mark.marked_range),
  })) };
}

export function decodeTimeline(value: unknown): ProjectDocument {
  const doc = timeline.parse(value);
  const layer = stack.parse(doc.tracks);
  return { name: doc.name, metadata: doc.metadata, globalStart: doc.global_start_time && tick(doc.global_start_time),
    stack: decodeNode(layer), tracks: layer.children.map(decodeTrack) };
}

function decodeTrack(value: unknown): ProjectTrack {
  const lane = track.parse(value);
  return { ...decodeNode(lane), kind: lane.kind, items: lane.children.map(decodeItem) };
}

function decodeItem(value: unknown): ProjectItem {
  const segment = element.parse(value);
  const node = { ...decodeNode(segment), range: interval(segment.source_range) };
  if (segment.OTIO_SCHEMA === 'Gap.1') return { ...node, kind: 'gap' };
  const key = segment.active_media_reference_key;
  if (Object.keys(segment.media_references).length !== 1 || !Object.hasOwn(segment.media_references, key)) {
    throw new Refusal('invalid_input', 'Each clip needs one active media reference.');
  }
  const ref = source.parse(segment.media_references[key]);
  return { ...node, kind: 'clip', reference: { key, name: ref.name, metadata: ref.metadata,
    targetUrl: ref.OTIO_SCHEMA === 'ExternalReference.1' ? ref.target_url : null,
    availableRange: ref.available_range && interval(ref.available_range) } };
}
