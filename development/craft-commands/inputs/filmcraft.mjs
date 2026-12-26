import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, mp4, output, play, project } from './common.mjs';

export const media = ['pattern.mp4'];
const halfSecond = 127008000000;
const name = 'Audit Cut';
const setup = play(['file.newProject', { name }]);
const video = ({ session }) => session.paths.input['pattern.mp4'];
const imported = async context => {
  await setup(context);
  const result = await call(context, 'file.import', { paths: [video(context)] });
  if (!result.items?.length || result.errors?.length) throw new Error('Setup did not import the generated clip.');
  return result.items;
};
const timeline = async context => {
  const items = await imported(context);
  await call(context, 'file.newSequenceFromClip', { items });
};
const newSequence = { name: 'Sample Timeline', width: 64, height: 64, fps: 24, audio: 1, video: 1 };
const rendering = context => ({ path: output(context.session, 'audit.mp4'), format: 'h264', hardwareEncoding: 'off', range: 'entire', wait: true });
const save = context => ({ path: output(context.session, 'audit.fcproj') });
const marker = { time: halfSecond, name: 'Middle', comment: 'Generated clip' };
const inspect = inspectCommand('project.inspect');
const onProject = params => ({ setup, params });
const onTimeline = params => ({ setup: timeline, params });

export function controls(path) {
  return {
    // FilmCraft names a bin itself when the input is not an object, so the control needs a required value.
    wrongType: { ...wrongType('playhead.set', { seconds: 1 }), setup: timeline,
      bad: session => session.command('playhead.set', { seconds: 'soon' }) },
    outside: outsideFile({ command: 'file.saveAs', setup: timeline, args: save }, path + '.fcproj'),
  };
}
const reads = inputs('command.list effects.list events.list history.list jobs.list lut.list presets.list project.inspect project.items file.templates project.columns.list');
const timelineReads = inputs('sequence.inspect mixer.inspect multicam.inspect captions.list');
const saved = { setup: timeline, params: save, files: file('audit.fcproj', project) };

export const commands = {
  ...Object.fromEntries(Object.entries(reads).map(([id, recipe]) => [id, { ...recipe, setup }])),
  ...Object.fromEntries(Object.entries(timelineReads).map(([id, recipe]) => [id, { ...recipe, setup: timeline }])),
  'graphics.list': { setup: async context => { await timeline(context); await call(context, 'graphics.newText', { text: 'Sample' }); } },
  'file.newProject': { params: { name } },
  'file.save': saved, 'file.saveAs': saved, 'file.saveCopy': saved,
  'file.import': { setup, params: context => ({ paths: [video(context)] }) },
  'file.mediaPropertiesFile': { params: context => ({ path: video(context) }) },
  'file.newBin': { ...onProject({ name: 'Sample Bin' }), inspection: inspect, compare: context => contains(context, 'Sample Bin') },
  'file.newSequence': { ...onProject(newSequence), inspection: inspect, compare: context => contains(context, newSequence.name) },
  'file.newSequenceFromClip': { setup: imported, params: ({ setup: items }) => ({ items }) },
  'file.newColorMatte': onProject({ color: '#39619c', seconds: 0.5 }),
  'file.newBlackVideo': onProject({ seconds: 0.5 }),
  'file.newAdjustmentLayer': onProject({ seconds: 0.5 }),
  'file.newTransparentVideo': onProject({}),
  'file.newOfflineFile': onProject({ name: 'Offline Sample', width: 64, height: 64, fps: 24, seconds: 1 }),
  'file.exportMedia': { setup: timeline, params: rendering, files: file('audit.mp4', mp4) },
  'sequence.addTracks': onTimeline({ video: 1, audio: 1 }),
  'sequence.addEdit': onTimeline({ time: halfSecond }),
  'sequence.addEditAllTracks': onTimeline({ time: halfSecond }),
  'markers.add': onTimeline({ ...marker, target: 'program' }),
  'markers.addChapter': onTimeline(marker),
  'markers.addRange': onTimeline({ ...marker, durationFrames: 4 }),
  'edit.selectAll': onTimeline({}), 'edit.deselectAll': onTimeline({}),
};
// A project with no outside media, for the export tool: it takes a project and not a clip.
const matte = {
  sourceRecipe: async context => {
    await setup(context);
    const { item } = await call(context, 'file.newColorMatte', { color: '#39619c', seconds: 1 });
    await call(context, 'file.newSequenceFromClip', { items: [item] });
  },
  save: context => ({ command: 'file.save', params: save(context), file: 'audit.fcproj' }),
  mime: project,
};

export const studio = {
  namespace: 'film', source: 'pattern.mp4', options: { format: 'h264' },
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source-1.mp4',
  open: async (context, path) => {
    const { items } = await call(context, 'file.import', { paths: [path] });
    await call(context, 'file.newSequenceFromClip', { items });
  },
  cases: {
    'file.exportMedia': { tool: 'film.export', input: { format: 'h264' }, sourceDocument: matte },
    ...Object.fromEntries([
      'sequence.inspect', 'sequence.addTracks', 'sequence.addEdit', 'sequence.addEditAllTracks', 'markers.add', 'markers.addChapter',
      'markers.addRange', 'project.inspect', 'project.items', 'file.newBin', 'file.newColorMatte', 'edit.selectAll',
      'edit.deselectAll', 'mixer.inspect', 'effects.list', 'presets.list',
    ].map(id => [id, commands[id]])),
  },
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: timeline };

const graphic = ['graphics.newText', { text: 'Sample' }];
const everything = [['edit.selectAll', {}]];
const splits = ['AudioIn', 'AudioOut', 'VideoIn', 'VideoOut'].map((kind, index) =>
  ['markers.markSplit' + kind, { seconds: 0.1 * (index + 1), target: 'program' }]);
const words = [{ text: 'Sample', start: 0, end: halfSecond, speaker: 0 }];
const importedItem = async context => (await call(context, 'file.import', { paths: [video(context)] })).items[0];

/** What a refused generated command is given to work on. */
export const states = [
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
