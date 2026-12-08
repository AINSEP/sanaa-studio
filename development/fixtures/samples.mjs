import { writeFileSync } from 'node:fs';

const time = value => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate: 24 });
const range = (start, duration) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: time(start), duration: time(duration) });
const object = (schema, name, extra) => ({ OTIO_SCHEMA: schema, name, metadata: {}, ...extra });
const node = (schema, name, extra) => object(schema, name, { markers: [], effects: [], ...extra });

function clip(name, path, duration) {
  const reference = object('ExternalReference.1', path, { target_url: path, available_range: null });
  return node('Clip.2', name, {
    source_range: range(24, duration), active_media_reference_key: 'DEFAULT_MEDIA',
    media_references: { DEFAULT_MEDIA: reference },
  });
}

export function writeSamples(output) {
  const picture = node('Track.1', 'Picture', { kind: 'Video', source_range: null, children: [
    clip('Tone opening', 'tone-gap.mp4', 96), node('Gap.1', 'Beat', { source_range: range(0, 24) }),
    clip('Portrait interlude', 'portrait-fractal.mp4', 72), clip('Speech closing', 'speech-bars.mp4', 96),
  ] });
  const tracks = node('Stack.1', 'Tracks', { source_range: null, children: [picture,
    node('Track.1', 'Guide', { kind: 'Audio', source_range: null, children: [] }),
  ] });
  const timeline = object('Timeline.1', 'Fixture sequence', { global_start_time: time(0), tracks });
  const srt = '1\n00:00:00,500 --> 00:00:02,500\nStudio test sequence\n\n2\n00:00:05,125 --> 00:00:07,001\nPortrait interlude\n';
  const vtt = 'WEBVTT\n\n00:00:00.500 --> 00:00:02.500\nStudio test sequence\n\n00:00:05.125 --> 00:00:07.001\nPortrait interlude\n';
  writeFileSync(output('sequence.otio'), JSON.stringify(timeline, null, 2) + '\n');
  writeFileSync(output('sequence.srt'), srt);
  writeFileSync(output('sequence.vtt'), vtt);
  return [
    { name: 'sequence.otio', kind: 'project', references: ['tone-gap.mp4', 'portrait-fractal.mp4', 'speech-bars.mp4'] },
    ...['sequence.srt', 'sequence.vtt'].map(name => ({ name, kind: 'captions', cueCount: 2 })),
  ];
}
