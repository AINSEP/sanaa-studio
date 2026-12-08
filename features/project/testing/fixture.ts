// An independent JSON-shaped OTIO fixture. The adapter itself does not produce this fixture.
const time = (value: number, rate = 24) => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate });
const range = (start: number, duration: number, rate = 24) => ({
  OTIO_SCHEMA: 'TimeRange.1', start_time: time(start, rate), duration: time(duration, rate),
});
const item = { name: '', markers: [], effects: [], metadata: {} };
export const cut = {
  OTIO_SCHEMA: 'Timeline.1', name: 'Round trip cut', global_start_time: time(100), metadata: { editorial: { note: 'keep' } },
  tracks: { ...item, OTIO_SCHEMA: 'Stack.1', source_range: null, children: [
    { ...item, OTIO_SCHEMA: 'Track.1', kind: 'Video', name: 'Picture', source_range: null, children: [
      { ...item, OTIO_SCHEMA: 'Gap.1', source_range: range(0, 12) },
      { ...item, OTIO_SCHEMA: 'Clip.2', name: 'First shot', active_media_reference_key: 'DEFAULT_MEDIA',
        source_range: range(30, 60, 30000 / 1001), metadata: { sanaa: { note: 'clip-local' } },
        markers: [{ OTIO_SCHEMA: 'Marker.2', name: 'Beat', color: 'RED', marked_range: range(35, 0, 30000 / 1001), metadata: {} }],
        media_references: { DEFAULT_MEDIA: {
          OTIO_SCHEMA: 'ExternalReference.1', name: 'Reference', target_url: 'file:///not/a/real/clip.mov', metadata: {}, available_range: null,
        } },
      },
    ] },
    { ...item, OTIO_SCHEMA: 'Track.1', kind: 'Audio', name: 'Guide', source_range: null, children: [] },
  ] },
};
