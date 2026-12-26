// Reviewed preparations for generated FilmCraft inputs, chosen by the engine's own refusal.
import { call } from './common.mjs';

const halfSecond = 127008000000;
const video = ({ session }) => session.paths.input['pattern.mp4'];
const graphic = ['graphics.newText', { text: 'Sample' }];
const everything = [['edit.selectAll', {}]];
const splits = ['AudioIn', 'AudioOut', 'VideoIn', 'VideoOut'].map((kind, index) =>
  ['markers.markSplit' + kind, { seconds: 0.1 * (index + 1), target: 'program' }]);
const words = [{ text: 'Sample', start: 0, end: halfSecond, speaker: 0 }];
const importedItem = async context => (await call(context, 'file.import', { paths: [video(context)] })).items[0];

// Seven more video and audio tracks, so that commands naming track 8 have one.
const moreTracks = [['sequence.addTracks', { video: 7, audio: 7 }]];
const layered = async context => {
  const made = await call(context, ...graphic);
  await call(context, 'graphics.newRectangle', { size: [20, 20], position: [10, 10] });
  await call(context, 'graphics.newRectangle', { size: [16, 16], position: [40, 40] });
  await call(context, 'graphics.selectLayer', { layers: [0, 1, 2] });
  return made;
};
const cameras = async context => {
  const item = await importedItem(context);
  const made = await call(context, 'clip.createMulticam', { items: Array.from({ length: 16 }, () => item), method: 'in', audio: 'camera1' });
  await call(context, 'file.newSequenceFromClip', { items: [made.item ?? made.sequence] });
  await call(context, 'playhead.set', { seconds: 0.2 });
};
const sounded = async context => {
  const { items } = await call(context, 'file.import', { paths: [context.session.paths.input['rag.ogg']] });
  await call(context, 'file.newSequenceFromClip', { items });
  await call(context, 'edit.selectAll', {});
};
const sourced = async context => {
  const item = await importedItem(context);
  await call(context, 'source.open', { item });
  return { id: item };
};
const captioned = [['captions.newTrack', { format: 'Subtitle' }], ['captions.add', { text: 'Sample', seconds: 0 }],
  ['captions.add', { text: 'Second', seconds: 4 }], ['playhead.set', { seconds: 0 }]];
// In and Out on the sequence and on the generated clip opened in the Source monitor.
const marked = async context => {
  await sourced(context);
  for (const target of ['program', 'source']) {
    await call(context, 'markers.markIn', { seconds: 0.1, target });
    await call(context, 'markers.markOut', { seconds: 0.6, target });
  }
};

/** What a refused generated command is given to work on. */
export const states = [
  { when: /there is no camera/u, steps: cameras },
  { when: /there is no track [AV]|targets are already at the edge/u, steps: moreTracks },
  { when: /select (?:two|three) or more|select three or more layers/u, steps: layered },
  { when: /sequence has no graphic/u, steps: [graphic, ['playhead.set', { seconds: 0.2 }]] },
  { when: /select (?:an |one or more )?audio clips?/u, steps: sounded },
  { when: /in the Source|clip is open in|no source clip/u, steps: sourced },
  { when: /mark an In/u, steps: marked },
  { when: /no clip under the playhead/u, steps: [['sequence.addEdit', { time: halfSecond }], ['playhead.set', { seconds: 0.2 }]] },
  { when: /no more captions|no such caption track|nothing to do|there are no captions/u, steps: captioned },
  { when: /clipboard is empty|copy a clip first/u, steps: [['edit.selectAll', {}], ['edit.copy', {}]] },
  { when: /nothing selected|no clips or captions|select a clip/u, steps: everything },
  { when: /nothing to redo/u, steps: [['sequence.addEdit', { time: halfSecond }], ['edit.undo', {}]] },
  { when: /no such marker/u, steps: [['markers.add', { target: 'program', name: 'Generated' }]] },
  { when: /select a graphic|select a clip or a graphic/u, steps: [graphic] },
  { when: /no multi-camera clip/u, steps: async context => {
    const item = await importedItem(context);
    const made = await call(context, 'clip.createMulticam', { items: [item, item], method: 'in', audio: 'camera1' });
    await call(context, 'file.newSequenceFromClip', { items: [made.item ?? made.sequence] });
    await call(context, 'playhead.set', { seconds: 0.2 });
  } },
  { when: /no caption track/u, steps: [['captions.newTrack', { format: 'Subtitle' }],
    ['captions.add', { text: 'Sample', seconds: 0 }]] },
  { when: /no such track item/u, steps: async context => {
    const made = await call(context, ...graphic);
    await call(context, 'effects.apply', { effect: 'gaussian_blur' });
    return made;
  } },
  { when: /not a Script/u, steps: [['script.importText', { name: 'Sample Script', text: 'INT. ROOM - DAY\nSample line.' }]] },
  { when: /no edit points selected/u, steps: [['sequence.addEdit', { time: halfSecond }], ['playhead.set', { seconds: 0.5 }],
    ['trim.selectNearest', { kind: 'roll' }]] },
  { when: /no transcript/u, steps: async context => {
    const item = await importedItem(context);
    await call(context, 'transcript.set', { item, transcript: { language: 'en', speakers: [{ name: 'Sample' }], words } });
  } },
  { when: /in the Project panel/u, steps: [['project.selectAll', {}]] },
  { when: /no split points/u, steps: splits },
  { when: /no clips selected|select clips|select (?:a|one or more) (?:video|audio) clip/u, steps: everything },
];
