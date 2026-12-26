import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { outsideFile, wrongType } from '../control.mjs';
import { inspectCommand } from '../direct.mjs';
import { call, contains, file, inputs, output, project, readable, svg, wav } from './common.mjs';

export const media = ['rag.ogg', 'clip.mp4'];
export const skips = { 'app.quit': 'Would close the engine process.' };
const name = 'Audit Session';
const newSession = { name, sample_rate: 48000, bit_depth: 24, template: 'blank' };
const setup = context => call(context, 'session.new', newSession);
const inspect = inspectCommand('session.inspect', { detail: 'full' });
const files = ({ session }) => ({
  input: key => session.paths.input[key],
  out: extension => output(session, 'audit' + extension),
});

function firstId(reply, names) {
  for (const key of names) {
    if (Number.isInteger(reply?.[key]) || typeof reply?.[key] === 'string') return reply[key];
    if (reply?.[key]?.id !== undefined) return reply[key].id;
  }
  if (typeof reply?.id === 'string' || Number.isInteger(reply?.id)) return reply.id;
  throw new Error('The setup did not report an identifier.');
}

async function audio(context) {
  const x = (command, params) => call(context, command, params);
  const { input, out } = files(context);
  await setup(context);
  const first = await x('file.import_audio', { path: input('rag.ogg') });
  const second = await x('file.import_audio', { path: input('rag.ogg'), at: 48000 });
  const tr = firstId(first.imported?.[0], ['track']);
  const tr2 = firstId(second.imported?.[0], ['track']);
  const document = await x('session.inspect', { detail: 'full' });
  const clips = (document.clips ?? document.tracks?.flatMap(track => track.clips ?? []) ?? []).filter(clip => clip.id !== undefined);
  if (clips.length < 2) throw new Error('The session inspection did not report the two generated clips.');
  const [clip] = clips;
  await x('edit.select', { tracks: [tr], clips: [clip.id], start: clip.start, end: clip.end });
  return { tr, tr2, clips, clip, x, input, out, session: context.session };
}

async function notes(c) {
  await c.x('track.new', { kind: 'midi', name: 'Notes' });
  const made = await c.x('midi.new_clip', { track: 'Notes', start: 0, length: 96000 });
  c.midi = firstId(made, ['clip']);
  for (const [pitch, start_ticks] of [[60, 0], [62, 240]]) {
    await c.x('midi.note_add', { clip: c.midi, pitch, start_ticks, length_ticks: 240 });
  }
  await c.x('edit.select', { tracks: ['Notes'], clips: [c.midi] });
  return c;
}

const plan = (params = {}, prerequisite) => ({
  setup: async context => {
    const state = await audio(context);
    await prerequisite?.(state);
    return state;
  },
  params: ({ setup: state }) => typeof params === 'function' ? params(state) : params,
});
const onMidi = (params, prerequisite) => plan(params, async c => { await notes(c); await prerequisite?.(c); });
const two = c => c.clips.slice(0, 2).map(clip => clip.id);
const clip = (params = {}) => c => ({ clip: c.clip.id, ...params });
const clips = (params = {}) => c => ({ clips: [c.clip.id], ...params });
const track = (params = {}) => c => ({ track: c.tr, ...params });
const path = (extension, params = {}) => c => ({ path: c.out(extension), ...params });
const folder = c => c.x('track.new', { kind: 'folder', name: 'Fold' });
const group = c => c.x('track.group', { name: 'G1', tracks: [c.tr, c.tr2] });
const bus = c => c.x('mix.new_bus', { name: 'Verb' });
const send = async c => {
  await bus(c);
  await c.x('mix.send', { track: c.tr, slot: 0, bus: 'Verb', level_db: -6 });
};
const insert = c => c.x('mix.insert', { track: c.tr, slot: 5, plugin: 'eq_1band' });
const effects = c => c.x('clip.effects_set', { clips: [c.clip.id], params: { input_gain: 3 } });
// The engine does not always keep a requested track name, so the new track is addressed by its id.
const instrument = async c => {
  [c.inst] = (await c.x('track.new', { kind: 'instrument', name: 'Inst', format: 'stereo' })).tracks;
  await c.x('mix.instrument', { track: c.inst, plugin: 'subtractive_synth' });
};
const onInstrument = (params = () => ({}), prerequisite = instrument) =>
  plan(c => ({ track: c.inst, ...params(c) }), prerequisite);
const target = async c => {
  await c.x('track.playlist_new', { track: c.tr, name: 'P2' });
  await c.x('track.designate_target_playlist', { tracks: [c.tr] });
  await c.x('track.playlist_select', { track: c.tr, index: 0 });
};
const automation = c => c.x('automation.write_range', {
  track: c.tr, param: 'volume', start: c.clip.start, end: c.clip.end, value: -6,
});
// The engine writes to one folder and reads from another.
const writeFixture = (command, extension, params) => async c => {
  const written = c.out(extension);
  await c.x(command, { path: written, ...params?.(c) });
  c.saved = await readable(c, written);
};
const saved = c => ({ path: c.saved });
const joined = (command, params) => c => c.x(command, typeof params === 'function' ? params(c) : params);
const sessionCopy = writeFixture('session.save_copy', '.scraft');
// A clip group file names its audio in a folder beside it, which has to be readable too.
const groupCopy = async c => {
  await writeFixture('file.export_clip_groups', '.scgrp')(c);
  await cp(c.out(' Audio'), join(c.session.folders.input, 'audit Audio'), { recursive: true });
};
const markerPair = async c => {
  await c.x('markers.add', { name: 'Start', at: 0 });
  await c.x('markers.add', { name: 'Second', at: 24000 });
};

export function controls(path) {
  const bounce = ({ setup: c }) => ({ path: c.out('.wav'), format: 'wav', start: 0, end: 24000 });
  return {
    // SoundCraft reads an optional parameter of the wrong type as absent, so the control needs a required one.
    wrongType: { ...wrongType('event.tempo', { bpm: 140 }), setup,
      bad: session => session.command('event.tempo', { bpm: 'fast' }) },
    outside: outsideFile({ command: 'file.bounce_mix', setup: audio, args: bounce }, path + '.wav'),
  };
}

const direct = params => ({ setup, params });
export const commands = {
  ...inputs('engine.plugins session.inspect session.audio_health video.list'),
  'session.new': { params: newSession },
  'audiosuite.process': plan({ process: 'reverse' }),
  'automation.set_point': plan(c => ({ track: c.tr, param: 'volume', at: c.clip.start + 1000, value: -6 })),
  'automation.write_range': plan(c => ({ track: c.tr, param: 'volume', start: c.clip.start, end: c.clip.end, value: -6 })),
  'clip.auto_rename': plan(clips({ name: 'Take', number: 1 }), joined('edit.select', c => ({ clips: [c.clip.id], sources: [c.clip.source] }))),
  'clip.clear': plan(c => ({ sources: [c.clip.source], with_clips: true }), joined('edit.select', c => ({ sources: [c.clip.source] }))),
  'clip.effects_set': plan(clips({ params: { input_gain: 3 } })),
  'clip.gain': plan({ db: -3 }),
  'clip.group': plan(c => ({ clips: two(c) })),
  'clip.inspect': plan(clip()),
  'clip.place_source': plan(c => ({ source: c.clip.source, at: 0 })),
  'clip.regroup': plan(c => ({ clips: two(c) }), async c => {
    await c.x('clip.group', { clips: two(c) });
    await c.x('clip.ungroup');
  }),
  'clip.remove_sync_point': plan(clips(), joined('clip.identify_sync_point', c => ({ clip: c.clip.id, at: c.clip.start + 4800 }))),
  'clip.rename': { ...plan(clip({ name: 'Renamed' })), inspection: inspect, compare: context => contains(context, 'Renamed') },
  'clip.unloop': plan({}, joined('clip.loop', clips({ count: 2 }))),
  'edit.copy_clip_effects': plan(clips(), effects),
  'edit.cut_clip_effects': plan(clips(), effects),
  'edit.copy_to_target_playlist': plan({}, target),
  'edit.move_to_target_playlist': plan({}, target),
  'edit.fades_create': plan(clip({ side: 'in', length: 4800 })),
  'edit.mode': direct({ mode: 'grid' }),
  'edit.paste': plan(c => ({ tracks: [c.tr], at: 0 }), joined('edit.copy')),
  'edit.paste_clip_gain': plan(c => ({ tracks: [c.tr], at: c.clips[1].start }), async c => {
    await c.x('clip.gain', { clips: [c.clip.id], db: -3 });
    await c.x('edit.copy_clip_gain');
  }),
  'edit.paste_clip_effects': plan(c => ({ clips: [c.clips[1].id] }), async c => {
    await effects(c);
    await c.x('edit.copy_clip_effects', { clips: [c.clip.id] });
  }),
  'edit.paste_merge_markers': plan({ at: 2700000 }, async c => {
    await markerPair(c);
    await c.x('edit.select', { tracks: [c.tr], start: 0, end: 2600000 });
    await c.x('edit.copy');
  }),
  'edit.paste_to_current_automation': plan(c => ({ tracks: [c.tr], at: c.clips[1].start, param: 'volume' }), async c => {
    await automation(c);
    await c.x('track.view', { tracks: [c.tr], view: 'volume' });
    await c.x('edit.copy_all_automation', { tracks: [c.tr], start: c.clip.start, end: c.clip.end });
  }),
  'edit.redo': plan({}, async c => {
    await c.x('track.rename', { track: c.tr, name: 'Zed' });
    await c.x('edit.undo');
  }),
  'edit.shift': plan({ by: 4800 }),
  'edit.space_clips': plan(c => ({ clips: two(c), gap: 2400 })),
  'edit.tool': direct({ tool: 'pencil' }),
  'edit.trim_clip': plan(c => ({ clip: c.clip.id, end: c.clip.end - 4800 })),
  'event.midi_note': onMidi(c => ({ clip: c.midi, pitch: 72, start_ticks: 0, length_ticks: 240 })),
  'event.move_song_start': plan({ to: 96000 }),
  'event.select_split_notes': onMidi(c => ({ clips: [c.midi], pitch_from: 60, pitch_to: 62, action: 'split' })),
  'event.step_input': onMidi({ track: 'Notes', pitch: 62 }),
  'event.tempo': direct({ bpm: 140 }),
  'event.tempo_constant': plan({ bpm: 120 }),
  'event.tempo_linear': plan({ start_bpm: 100, end_bpm: 140 }),
  'event.tempo_parabolic': plan({ start_bpm: 100, end_bpm: 140 }),
  'event.tempo_s_curve': plan({ start_bpm: 100, end_bpm: 140 }),
  'event.tempo_stretch': plan({ factor: 1.5 }),
  'file.bounce_mix': { ...plan(path('.wav', { format: 'wav' })), files: file('audit.wav', wav) },
  'file.bounce_stems': plan(c => ({ dir: c.out('-stems'), format: 'wav' })),
  'file.export_clip_groups': plan(path('.scgrp'), joined('clip.group', c => ({ clips: two(c) }))),
  'file.export_clips': plan(c => ({ dir: c.out('-clips') })),
  'file.export_midi': { ...onMidi(path('.mid', { tracks: ['Notes'] })), files: file('audit.mid', 'audio/midi') },
  'file.export_selected_tracks_as_session': plan(c => ({ path: c.out('.scraft'), tracks: [c.tr] })),
  'file.export_sibelius': onMidi(path('.musicxml')),
  'file.print_score': { ...onMidi(path('.svg')), files: file('audit.svg', svg) },
  'file.import_audio': { setup, params: context => ({ path: files(context).input('rag.ogg') }) },
  'file.import_clip_groups': plan(saved, async c => {
    await c.x('clip.group', { clips: two(c) });
    await groupCopy(c);
  }),
  'file.import_midi': onMidi(saved, writeFixture('file.export_midi', '.mid', () => ({ tracks: ['Notes'] }))),
  'file.import_session_data': plan(saved, sessionCopy),
  'file.import_video': { setup, params: context => ({ path: files(context).input('clip.mp4') }) },
  'markers.delete': plan({ number: 1 }, markerPair),
  'markers.edit': plan({ number: 1, name: 'Start' }, markerPair),
  'markers.recall': plan({ number: 2 }, markerPair),
  'midi.new_clip': onMidi({ track: 'Notes', start: 200000, length: 96000 }),
  'midi.note_add': onMidi(c => ({ clip: c.midi, pitch: 72, start_ticks: 100 })),
  'midi.note_delete': onMidi(c => ({ clip: c.midi, indices: [0] })),
  'midi.note_edit': onMidi(c => ({ clip: c.midi, index: 0, pitch: 61 })),
  'midi.notes': onMidi(c => ({ clip: c.midi })),
  'midi.notes_move': onMidi(c => ({ clip: c.midi, indices: [0], semitones: 2 })),
  'mix.automation_mode': plan({ mode: 'touch' }),
  'mix.insert': plan({ slot: 5, plugin: 'eq_1band', params: { gain: 3 } }),
  'mix.insert_bypass': plan({ slot: 5, value: true }, insert),
  'mix.insert_move': plan({ from: 5, to: 6 }, insert),
  'mix.insert_param': plan({ slot: 5, param: 'gain', value: 4 }, insert),
  'mix.insert_params': plan({ slot: 5, params: { gain: 4 } }, insert),
  'mix.insert_remove': plan({ slot: 5 }, insert),
  'mix.insert_state': plan(track({ slot: 5, state: null }), insert),
  'mix.instrument': onInstrument(() => ({ plugin: 'drum_synth' })),
  'mix.instrument_param': plan(async c => {
    const list = await c.x('engine.plugins');
    const param = list.find(item => item.id === 'subtractive_synth').params[0];
    return { track: c.inst, param: param.id, value: param.max };
  }, instrument),
  'mix.new_bus': plan({ name: 'Delay' }),
  'mix.pan': plan({ pan: 0.5 }),
  'mix.sampler_clear': onInstrument(undefined, async c => {
    await instrument(c);
    await c.x('mix.sampler_load', { track: c.inst, path: c.input('rag.ogg') });
  }),
  'mix.sampler_load': onInstrument(c => ({ path: c.input('rag.ogg') })),
  'mix.send': plan({ slot: 0, bus: 'Verb', level_db: -6 }, bus),
  'mix.send_level': plan({ slot: 0, db: -3 }, send),
  'mix.send_remove': plan({ slot: 0 }, send),
  'mix.send_surround_pan': plan({ slot: 0, x: 0.5 }, async c => {
    await c.x('mix.new_bus', { name: 'Sur', format: '5.1' });
    await c.x('mix.send', { track: c.tr, slot: 0, bus: 'Sur' });
  }),
  'mix.trim': plan({ db: -2 }),
  'mix.volume': plan({ db: -6 }),
  'options.prepare_dpe_tracks': plan(c => ({ tracks: [c.tr] })),
  'options.scrolling': direct({ mode: 'page' }),
  'session.open': plan(saved, sessionCopy),
  'session.revert': plan({}, async c => {
    await sessionCopy(c);
    await c.x('session.open', { path: c.saved });
    await c.x('track.rename', { track: c.tr, name: 'Zed' });
  }),
  'session.save': { ...plan(path('.scraft')), files: file('audit.scraft', project) },
  'session.save_as': { ...plan(path('.scraft')), files: file('audit.scraft', project) },
  'session.save_copy': { ...plan(path('.scraft')), files: file('audit.scraft', project) },
  'session.save_template': plan(path('.scraft')),
  'setup.current_feet_frames': direct({ feet_frames: '10+08' }),
  'setup.current_timecode': direct({ timecode: '01:00:00:00' }),
  'setup.main_format': direct({ format: '5.1' }),
  'track.new': direct({ kind: 'audio', name: 'Extra', format: 'stereo' }),
  'track.change_width': plan({ format: 'stereo' }),
  'track.coalesce_vca': plan({ tracks: ['V'] }, async c => {
    await c.x('track.new', { kind: 'vca', name: 'V' });
    await c.x('track.vca', { tracks: [c.tr], vca: 'V' });
  }),
  'track.color': plan({ color: [200, 40, 40] }),
  'track.comments': plan(track({ comments: 'Sample tone' })),
  'track.convert_aux_to_folder': plan({ tracks: ['Aux9'] }, joined('track.new', { kind: 'aux', name: 'Aux9', format: 'stereo' })),
  'track.extract_midi': onMidi({ tracks: ['Notes'] }),
  'track.folder_toggle': plan({ track: 'Fold', open: false }, folder),
  'track.move_to_folder': plan(c => ({ tracks: [c.tr], folder: 'Fold' }), folder),
  'track.group_modify': plan({ group: 'G1', name: 'G2' }, group),
  'track.group_toggle': plan({ group: 'G1' }, group),
  'track.ungroup': plan({ group: 'G1' }, group),
  'track.height': plan({ height: 'large' }),
  'track.input': plan({ input: 'Verb' }),
  'track.output': plan({ output: 'Verb' }),
  'track.inspect': plan(track()),
  'track.load_preset': plan(c => ({ path: c.saved, tracks: [c.tr2] }), writeFixture('track.save_preset', '.json', track())),
  'track.save_preset': { ...plan(c => ({ path: c.out('.json'), track: c.tr })), files: file('audit.json', 'application/json') },
  'track.move': plan(track({ to: 2 })),
  'track.playlist_promote': plan(track({ playlist: 0 }), joined('track.playlist_duplicate', track({ name: 'P2' }))),
  'track.playlist_select': plan(track({ index: 0 }), joined('track.playlist_new', track({ name: 'P2' }))),
  'track.rename': plan(track({ name: 'Zed' })),
  'track.scroll_to': plan(c => ({ track: c.tr2 })),
  'track.trim_automation_write': plan({ db: -2 }),
  'track.view': plan({ view: 'volume' }),
  'transport.locate': direct({ at: 96000 }),
  'video.offset': plan({ at: 96000 }, joined('file.import_video', c => ({ path: c.input('clip.mp4') }))),
  'view.grid': direct({ format: 'min_secs' }),
  'view.main_counter': direct({ format: 'samples' }),
  'view.nudge': direct({ format: 'min_secs' }),
  'view.ruler': direct({ ruler: 'samples', visible: true }),
  'view.zoom_by': direct({ factor: 2 }),
};

export const studio = {
  namespace: 'sound', source: 'tone.wav', options: { format: 'wav' },
  // The staged name and open steps of the Studio adapter, for the direct side of each comparison.
  staged: 'source.wav',
  open: async (context, path) => {
    const { imported: [{ track }] } = await call(context, 'file.import_audio', { path });
    await call(context, 'edit.select', { tracks: [track] });
  },
  cases: {
    'file.bounce_mix': { tool: 'sound.export', input: { format: 'wav' } },
    ...Object.fromEntries(Object.entries({
      'clip.gain': { db: -3 }, 'edit.mode': { mode: 'grid' }, 'event.tempo': { bpm: 140 }, 'mix.pan': { pan: 0.5 },
      'mix.trim': { db: -2 }, 'mix.volume': { db: -6 }, 'options.scrolling': { mode: 'page' },
      'session.inspect': { detail: 'full' }, 'track.color': { color: [200, 40, 40] }, 'track.height': { height: 'large' },
      'track.new': { kind: 'audio', name: 'Extra', format: 'stereo' }, 'track.view': { view: 'volume' },
      'transport.locate': { at: 96000 }, 'view.grid': { format: 'min_secs' }, 'view.main_counter': { format: 'samples' },
      'view.zoom_by': { factor: 2 },
    }).map(([id, params]) => [id, { params }])),
  },
};

export const observe = inspect;

/** The open document for commands whose input is generated from the catalog. */
export const ordinary = { setup: audio, ids: ({ tr, clip }) => ({ track: tr, clip: clip.id }) };

/** What a refused generated command is given to work on. */
export const states = [
  { when: /clipboard is empty/u, steps: [['edit.copy', {}]] },
  { when: /no MIDI or instrument tracks/u, steps: [['track.new', { kind: 'midi', name: 'Notes' }]] },
  { when: /no track named `Generated`/u, steps: [['track.new', { kind: 'vca', name: 'Generated' }]] },
];
