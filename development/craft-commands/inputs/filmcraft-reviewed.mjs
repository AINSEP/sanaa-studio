// Reviewed FilmCraft inputs for commands which need graphic layers, a script take, a mask, a caption or a saved preset.
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { call, differs, gains, loses, mp4, on, output, play, readable, writes } from './common.mjs';

const halfSecond = 127008000000;
const project = ['file.newProject', { name: 'Audit Cut' }];
const video = ({ session }) => session.paths.input['pattern.mp4'];
const importedItem = async context => (await call(context, 'file.import', { paths: [video(context)] })).items[0];
const timeline = async context => {
  await call(context, ...project);
  const item = await importedItem(context);
  await call(context, 'file.newSequenceFromClip', { items: [item] });
  return item;
};
const then = (...steps) => async context => {
  await timeline(context);
  return play(...steps)(context);
};
const every = (ids, recipe) => Object.fromEntries(ids.split(/\s+/).filter(Boolean).map(id => [id, recipe(id)]));

const layered = async context => {
  await timeline(context);
  await call(context, 'playhead.set', { seconds: 0.2 });
  const { clip } = await call(context, 'graphics.newText', { text: 'Sample' });
  await call(context, 'graphics.newRectangle', { clip, size: [20, 20], position: [20, 20] });
  await call(context, 'graphics.newRectangle', { clip, size: [16, 16], position: [40, 40] });
  await call(context, 'graphics.selectLayer', { clip, layers: [0, 1, 2] });
  return clip;
};
const arranges = 'graphics.distributeHorizontally graphics.distributeSpaceHorizontally graphics.distributeSpaceVertically graphics.distributeVertically';
const aligns = ['alignGroup', 'alignSelection'].flatMap(group => ['bottom', 'hcenter', 'left', 'right', 'top', 'vcenter']
  .map(edge => `graphics.${group}.${edge}`)).join(' ');

// Sixteen different items, so that the multi-camera sequence has sixteen cameras.
const cameras = async context => {
  await call(context, ...project);
  const paths = Array.from({ length: 16 }, (_, index) => join(context.session.folders.input, `camera-${index + 1}.mp4`));
  await Promise.all(paths.map(path => copyFile(video(context), path)));
  const { items } = await call(context, 'file.import', { paths });
  const made = await call(context, 'clip.createMulticam', { items, method: 'in', audio: 'camera1' });
  await call(context, 'file.newSequenceFromClip', { items: [made.item ?? made.sequence] });
  await call(context, 'playhead.set', { seconds: 0.2 });
};
const cuts = ['cutToCamera', 'selectCamera'].flatMap(name => Array.from({ length: 8 }, (_, index) => `multicam.${name}${index + 2}`)).join(' ');

const scripted = async context => {
  await call(context, ...project);
  const source = await importedItem(context);
  const { item } = await call(context, 'script.importText', { name: 'Sample Script', text: 'INT. ROOM - DAY\nSample line.\nThird line.\nFourth line.' });
  const { slate } = await call(context, 'script.addSlate', { item, name: 'Audit Slate' });
  return { item, slate, source };
};
const addTake = (context, { item, slate, source }) => call(context, 'script.addTake', { item, slate, source, startLine: 1, endLine: 2 });
const taken = async context => {
  const made = await scripted(context);
  const { take } = await addTake(context, made);
  return { ...made, take };
};
const markedTake = async context => {
  const made = await taken(context);
  const { item, take } = made;
  const reply = await call(context, 'script.addMark', { item, take, line: 1, sourceTime: 0 });
  return { ...made, mark: reply.mark ?? reply.id };
};
const twoTakes = async context => {
  const made = await taken(context);
  await addTake(context, made);
  return made;
};
const otherSource = async context => {
  const made = await taken(context);
  const path = join(context.session.folders.input, 'second-source.mp4');
  await copyFile(video(context), path);
  const { items } = await call(context, 'file.import', { paths: [path] });
  return { ...made, other: items[0] };
};
const inScript = ({ item }) => ({ item });
const takeOnly = ({ item, take }) => ({ item, take });
const onTake = (setup, params, check) => on(setup, made => ({ ...takeOnly(made), ...params }), check);
const inSlate = params => on(taken, ({ item, slate }) => ({ item, slate, ...params }), differs('script.inspect', inScript));

const masked = async context => {
  await timeline(context);
  await call(context, 'edit.selectAll', {});
  const { clip, effect, mask } = await call(context, 'masks.add', { shape: 'rectangle' });
  return { clip, effect, mask };
};
const onMask = (params, check) => on(masked, made => ({ ...made, ...params }), check);
const changesMask = params => onMask(params, differs('masks.list', ({ clip }) => ({ clip })));

const blurred = async context => {
  await timeline(context);
  await call(context, 'edit.selectAll', {});
  const { applied: [{ clip, index }] } = await call(context, 'effects.apply', { effect: 'gaussian_blur' });
  return { clip, effect: index, param: 'blurriness' };
};
const animated = async context => {
  const target = await blurred(context);
  await call(context, 'playhead.set', { seconds: 0 });
  await call(context, 'effects.toggleAnimation', target);
  await call(context, 'effects.addKeyframe', { ...target, time: halfSecond });
  return target;
};
const onEffect = (setup, params = {}, check = {}) => on(setup, target => ({ ...target, ...params }), check);
const onKeyframe = (params, check) => on(animated, target => ({ ...target, mediaTime: halfSecond, ...params }), check);
const effectShown = differs('sequence.inspect');

const captioned = async context => {
  await timeline(context);
  const { track } = await call(context, 'captions.newTrack', { format: 'Subtitle' });
  const { caption: first } = await call(context, 'captions.add', { text: 'Sample', seconds: 0 });
  const { caption: second } = await call(context, 'captions.add', { text: 'Second', seconds: 4 });
  return { track, first, second };
};
const onCaption = params => on(captioned, params, differs('captions.list'));
const programRange = then(
  ['markers.markIn', { seconds: 0.1, target: 'program' }],
  ['markers.markOut', { seconds: 0.6, target: 'program' }],
);
const subtitles = async context => {
  await timeline(context);
  const path = join(context.session.folders.input, 'audit.srt');
  await writeFile(path, '1\n00:00:00,000 --> 00:00:00,500\nAudit subtitle\n');
  return path;
};

const queued = async context => {
  await timeline(context);
  for (const name of ['audit.mp4', 'audit-second.mp4']) {
    await call(context, 'export.queue.add', { path: output(context.session, name), format: 'h264', hardwareEncoding: 'off' });
  }
};
const cancelled = async context => {
  await queued(context);
  await call(context, 'export.queue.cancel', { id: 1, wait: true });
};
const inQueue = (setup, params) => on(setup, params, differs('export.queue.list'));

const templated = async context => {
  await timeline(context);
  const found = await call(context, 'graphics.template.list', {});
  return (found.templates ?? found)[0].id;
};

const searchBin = async context => {
  await call(context, ...project);
  const made = await call(context, 'file.newSearchBin', { name: 'Audit Search', text: 'pattern' });
  return made.bin ?? made.id;
};
const onSearch = (params, check) => on(searchBin, bin => ({ bin, ...params }), check);

const matte = async context => {
  await call(context, ...project);
  const { item } = await call(context, 'file.newColorMatte', { color: '#000000' });
  const made = await call(context, 'file.newBin', { name: 'Audit Bin' });
  return { item, bin: made.bin ?? made.id };
};
const viewed = [project, ['project.viewPreset.saveAs', { name: 'Audit View', slot: 1 }]];
const onView = (params, check) => on(play(...viewed), params, check);

const presetName = 'Audit Preset';
const saved = async context => {
  const { clip } = await blurred(context);
  await call(context, 'presets.save', { clip, name: presetName });
  return clip;
};
const exportedPresets = async context => {
  await saved(context);
  const path = output(context.session, 'audit-presets.json');
  await call(context, 'presets.export', { path });
  await call(context, 'presets.delete', { name: presetName });
  return readable(context, path);
};
const has = gains('presets.list', presetName);
const gone = loses('presets.list', presetName);

const exportPreset = [project, ['export.presets.save', { name: presetName }]];
const onExportPreset = (params, check) => on(play(...exportPreset), { name: presetName, ...params }, check);

const audio = async context => {
  await call(context, ...project);
  const { items } = await call(context, 'file.import', { paths: [context.session.paths.input['rag.ogg']] });
  await call(context, 'file.newSequenceFromClip', { items });
  await call(context, 'edit.selectAll', {});
};
const typed = type => async context => {
  await audio(context);
  await call(context, 'essentialSound.setType', { type });
};
const soundPreset = async context => {
  await typed('dialogue')(context);
  await call(context, 'essentialSound.savePreset', { name: presetName });
};

const mixing = (...steps) => then(['mixer.addSubmix', {}], ...steps);
const audioEffect = async context => {
  const found = await call(context, 'effects.list', { kind: 'Audio' });
  return (found.effects ?? found).find(effect => /reverb/u.test(effect.id)).id;
};
const addInsert = async context => {
  await mixing()(context);
  const effect = await audioEffect(context);
  await call(context, 'mixer.addInsert', { strip: 'A1', effect, slot: 0 });
};
const newInsert = async context => {
  await mixing()(context);
  return audioEffect(context);
};
const sending = mixing(['mixer.addSend', { strip: 'A1', target: 'S1' }]);
const automated = mixing(['mixer.setKeyframe', { strip: 'A1', time: 0, value: -6 }]);
const onMixer = (setup, params) => on(setup, params, differs('mixer.inspect'));

// Only the third track of each kind is targeted and patched, so that targets can move in both directions.
const retargeted = then(['sequence.addTracks', { video: 4, audio: 4 }], ...['V', 'A'].flatMap(kind => [1, 2, 3, 4, 5]
  .map(number => ['timeline.setTargeting', { track: `${kind}${number}`, targeted: number === 3, sourcePatch: number === 3 }])));
const selected = [['sequence.addTracks', { video: 2, audio: 2 }], ['edit.selectAll', {}]];

const firstClip = kind => async context => (await call(context, 'sequence.inspect', {}))[kind][0].items[0].clip;
const videoClip = async context => {
  await timeline(context);
  return firstClip('video')(context);
};
const audioClip = async context => {
  await audio(context);
  return firstClip('audio')(context);
};
const onClip = (params, check) => on(videoClip, clip => ({ clip, ...params }), check);

const shortcut = 'sequence.addEdit';
const onShortcut = (params, check) => on(play(project), { command: shortcut, ...params }, check);
const binding = differs('shortcuts.get', { command: shortcut });

export const reviewed = {
  ...every(`${aligns} ${arranges}`, () => on(layered, clip => ({ clip }), differs('graphics.list', clip => ({ clip })))),
  ...every(cuts, () => on(cameras, {}, {})),

  'script.addMark': onTake(taken, { line: 1, sourceTime: 0 }, differs('script.inspect', inScript)),
  'script.cueLine': onTake(markedTake, { line: 1 }),
  'script.cueMark': on(markedTake, ({ item, take, mark }) => ({ item, take, mark })),
  'script.deleteMark': on(markedTake, ({ item, take, mark }) => ({ item, take, mark }), differs('script.inspect', inScript)),
  'script.moveMark': on(markedTake, ({ item, take, mark }) => ({ item, take, mark, line: 2 }), differs('script.inspect', inScript)),
  'script.deleteTake': onTake(taken, {}, differs('script.inspect', inScript)),
  'script.moveTake': onTake(twoTakes, { direction: 1 }, differs('script.inspect', inScript)),
  'script.rebindTake': on(otherSource, ({ item, take, other }) => ({ item, take, source: other }), differs('script.inspect', inScript)),
  'script.setTakeStyle': onTake(taken, { offscreenLines: [2] }, differs('script.inspect', inScript)),
  'script.setCoverage': onTake(taken, { startLine: 2, endLine: 2 }, differs('script.inspect', inScript)),
  'script.setMarkTime': on(markedTake, ({ item, take, mark }) => ({ item, take, mark, sourceTime: halfSecond })),
  'script.setThumbnailTime': onTake(taken, { time: halfSecond }),
  'script.deleteSlate': inSlate({}),
  'script.shiftSlate': inSlate({ delta: 1 }),
  'script.moveThumbnail': on(taken, ({ item, slate }) => ({ item, slate, line: 2 })),

  'masks.addVertex': changesMask({ after: 0, at: [1, 1] }),
  'masks.moveVertex': changesMask({ vertex: 0, to: [5, 5] }),
  'masks.remove': changesMask({}),
  'masks.removeVertex': changesMask({ vertex: 0 }),
  'masks.roundCorners': changesMask({ radius: 2 }),
  'masks.set': changesMask({ name: 'Audit Mask' }),
  'masks.toggleVertexSmooth': changesMask({ vertex: 0 }),
  'masks.track': onMask({ direction: 'forward', frames: 2 }),
  'masks.select': onMask({}),

  'effects.addKeyframe': onEffect(blurred, { time: halfSecond }),
  'effects.toggleAnimation': onEffect(blurred, {}, differs('sequence.inspect')),
  'effects.setParam': onEffect(blurred, { value: 12 }, differs('sequence.inspect')),
  'effects.resetParam': onEffect(blurred),
  'effects.deleteKeyframe': onKeyframe({}, effectShown),
  'effects.moveKeyframe': onKeyframe({ to: halfSecond * 2 }),
  'effects.setKeyframe': onKeyframe({ value: 30 }),
  'effects.setInterpolation': onKeyframe({ interpolation: 'linear' }),

  'captions.delete': onCaption(({ first }) => ({ captions: [first] })),
  'captions.export': {
    setup: captioned,
    params: context => ({ track: context.setup.track, path: output(context.session, 'audit.srt'), format: 'srt' }),
    files: [{ file: 'audit.srt', mime: 'text/plain', includes: 'Second' }],
  },
  'captions.goTo': on(captioned, ({ second }) => ({ caption: second })),
  'captions.next': on(captioned),
  'captions.select': on(captioned, ({ first }) => ({ captions: [first] })),
  'captions.setText': on(captioned, ({ first }) => ({ caption: first, text: 'Revised subtitle' }),
    gains('captions.list', 'Revised subtitle')),
  'captions.setTimes': onCaption(({ first }) => ({ caption: first, startSeconds: 0.25, endSeconds: 1 })),
  'markers.addRangeInOut': on(programRange, { name: 'Audit Range' }),
  'markers.clearIn': on(programRange, { target: 'program' }),
  'markers.clearOut': on(programRange, { target: 'program' }),
  'markers.clearInOut': on(programRange, { target: 'program' }),

  'captions.duplicate': onCaption(({ first }) => ({ captions: [first], delta: halfSecond * 20 })),
  'captions.merge': onCaption(({ first, second }) => ({ captions: [first, second] })),
  'captions.move': onCaption(({ second }) => ({ captions: [second], delta: halfSecond })),
  'captions.split': onCaption(({ first }) => ({ caption: first, time: halfSecond })),
  'captions.trim': onCaption(({ first }) => ({ caption: first, edge: 'out', delta: -halfSecond })),
  'captions.setTrack': on(captioned, ({ track }) => ({ track, name: 'Audit Track' }), gains('captions.list', 'Audit Track')),
  'captions.deleteTrack': onCaption(({ track }) => ({ track })),
  'captions.import': on(subtitles, path => ({ path }), gains('captions.list', 'Audit subtitle')),

  'export.queue.move': inQueue(queued, { id: 2, to: 0 }),
  'export.queue.remove': inQueue(queued, { id: 1 }),
  'export.queue.retry': inQueue(cancelled, { id: 1 }),
  'export.queue.start': { setup: queued, params: { wait: true }, files: [{ file: 'audit.mp4', mime: mp4 }] },

  'graphics.template.apply': on(templated, template => ({ template }), differs('sequence.inspect')),
  'graphics.template.thumbnail': {
    setup: templated, params: context => ({ template: context.setup, path: output(context.session, 'thumbnail.png') }),
    files: [{ file: 'thumbnail.png', mime: 'image/png' }],
  },

  'project.editSearchBin': onSearch({ name: 'Audit Renamed' }),
  'project.deleteSearchBin': onSearch({}),
  'project.searchBinItems': onSearch({}),
  'project.renameBin': on(matte, ({ bin }) => ({ bin, name: 'Audit Renamed' }), gains('project.inspect', 'Audit Renamed')),
  'project.moveToBin': on(matte, ({ item, bin }) => ({ items: [item], bin }), differs('project.inspect')),
  'project.matteColor': on(matte, ({ item }) => ({ item, color: '#3159a2' })),

  'project.viewPreset.save': onView({}),
  'project.viewPreset.restore': onView({ slot: 1 }),
  'project.viewPreset.rename': onView({ slot: 1, name: 'Audit Renamed' }, gains('project.viewPreset.list', 'Audit Renamed')),
  'project.viewPreset.delete': onView({ slot: 1 }, loses('project.viewPreset.list', 'Audit View')),

  'presets.save': on(blurred, ({ clip }) => ({ clip, name: presetName }), has),
  'presets.apply': on(saved, clip => ({ preset: presetName, clips: [clip] })),
  'presets.delete': on(saved, { name: presetName }, gone),
  'presets.rename': on(saved, { name: presetName, to: 'Audit Renamed' }, gains('presets.list', 'Audit Renamed')),
  'presets.export': writes('audit-presets.json', presetName, {}, saved),
  'presets.import': on(exportedPresets, path => ({ path }), has),

  'export.presets.get': onExportPreset({}),
  'export.presets.favorite': onExportPreset({ favorite: true }),
  'export.presets.delete': onExportPreset({}, loses('export.presets.list', presetName)),

  'essentialSound.savePreset': on(typed('dialogue'), { name: presetName }),
  'essentialSound.applyPreset': on(soundPreset, { preset: presetName, type: 'dialogue' }),
  'essentialSound.deletePreset': on(soundPreset, { name: presetName, type: 'dialogue' }),
  'essentialSound.generateDucking': on(typed('music'), {}),
  'essentialSound.set': on(typed('dialogue'), { key: 'repair.noise.on', value: true }),

  'colors.removeCustom': on(play(project, ['colors.addCustom', { color: '#3159a2' }]), { color: '#3159a2' }),
  'colors.updateCustom': on(play(project, ['colors.addCustom', { color: '#3159a2' }]), { color: '#3159a2', name: 'Audit Color' }),

  'mixer.addInsert': on(newInsert, effect => ({ strip: 'A1', effect, slot: 0 }), differs('mixer.inspect')),
  'mixer.setInsert': onMixer(addInsert, { strip: 'A1', slot: 0, enabled: false }),
  'mixer.removeInsert': onMixer(addInsert, { strip: 'A1', slot: 0 }),
  'mixer.addSend': onMixer(mixing(), { strip: 'A1', target: 'S1' }),
  'mixer.setSend': onMixer(sending, { strip: 'A1', send: 0, levelDb: -6 }),
  'mixer.removeSend': onMixer(sending, { strip: 'A1', send: 0 }),
  'mixer.moveKeyframe': onMixer(automated, { strip: 'A1', time: 0, newTime: halfSecond }),
  'mixer.deleteKeyframe': onMixer(automated, { strip: 'A1', time: 0 }),
  'mixer.deleteSubmix': onMixer(mixing(), { strip: 'S1' }),

  ...every('timeline.moveAudioTargetsDown timeline.moveAudioTargetsUp timeline.moveVideoTargetsDown timeline.moveVideoTargetsUp',
    () => on(retargeted)),
  'timeline.nudgeUp': on(then(...selected), {}, differs('sequence.inspect')),
  'timeline.nudgeDown': on(then(...selected, ['timeline.nudgeUp', {}]), {}, differs('sequence.inspect')),

  'clip.rename': onClip({ name: 'Audit Renamed' }, gains('sequence.inspect', 'Audit Renamed')),
  'clipMixer.set': on(audioClip, clip => ({ clip, effect: 'volume', param: 'level', value: -6 })),
  'effects.select': on(blurred, ({ clip, effect }) => ({ clip, effect })),
  'lumetri.exportCube': {
    setup: async context => {
      const clip = await videoClip(context);
      await call(context, 'lumetri.applyPreset', { name: 'Teal Shadows, Warm Skin', clips: [clip] });
      return clip;
    }, params: context => ({ clip: context.setup, path: output(context.session, 'audit.cube'), size: 5 }),
    files: [{ file: 'audit.cube', mime: 'text/plain' }],
  },
  'timeline.slipPreview': onClip({ delta: 0 }),
  'trim.selectEditPoint': onClip({ edge: 'out', kind: 'trim' }),
  'captions.setStyle': on(captioned, ({ track }) => ({ track, margin: 4 })),
  'captions.previous': on(then(['captions.newTrack', { format: 'Subtitle' }], ['captions.add', { text: 'Sample', seconds: 0 }],
    ['playhead.set', { seconds: 0.8 }])),

  'shortcuts.get': onShortcut({}),
  'shortcuts.set': onShortcut({ keys: 'Cmd+Shift+Y' }, binding),
  'shortcuts.clear': onShortcut({}, binding),
};
