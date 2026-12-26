import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { rankCommands, type SearchableCommand } from '../src/index.js';

const commands: SearchableCommand[] = [
  { id: 'filter.noise.addNoise', label: 'Add Noise', params: 'amount' },
  { id: 'filter.noise.reduceNoise', label: 'Reduce Noise', params: 'strength' },
  { id: 'audio.dynamics', label: 'Dynamic Range Compression', params: 'threshold, ratio' },
  { id: 'essentialSound.set', label: 'Essential Sound Setting', params: 'repair.noise.amount | clarity.eqPreset | creative.reverbPreset' },
  { id: 'track.bypass_reverb', label: 'Reverb', params: 'tracks, bypass' },
  { id: 'event.tempo_stretch', label: 'Stretch', params: 'factor | length' },
  { id: 'audio.process', label: 'Audio Process', params: 'process: normalize | timestretch | pitch_shift' },
  { id: 'tween.add_hint', label: 'Add Shape Hint', params: 'layer, frame' },
  { id: 'timeline.insert_frame', label: 'Frame', params: 'layer, frame, count' },
  { id: 'image.canvasSize', label: 'Canvas Size', params: 'width, height' },
  { id: 'paint.historyBrush', label: 'History Brush', params: 'source of another canvas size' },
  { id: 'captions.split', label: 'Split Caption', params: 'caption, time' },
  { id: 'timeline.razor', label: 'Razor', params: 'clip, time, track' },
  { id: 'clip.volumeDown', label: 'Volume Down', params: 'clips' },
  { id: 'clip.speedDuration', label: 'Speed/Duration', params: 'clips, speed, reverse' },
];

test('editor vocabulary finds the operation across IDs, labels and parameter choices', () => {
  for (const [query, id] of [
    ['noise reduction', 'filter.noise.reduceNoise'],
    ['compressor', 'audio.dynamics'],
    ['equalizer', 'essentialSound.set'],
    ['reverb', 'track.bypass_reverb'],
    ['time stretch', 'audio.process'],
    ['add a new frame', 'timeline.insert_frame'],
    ['change canvas size', 'image.canvasSize'],
    ['split a clip at the playhead', 'timeline.razor'],
    ['slow down a clip', 'clip.speedDuration'],
  ] as const) assert.equal(rankCommands(commands, query, 1)[0]?.id, id, query);
});

test('exact IDs and established label matches keep their ranking', () => {
  for (const [query, id] of [
    ['captions.split', 'captions.split'],
    ['split caption', 'captions.split'],
    ['add shape hint', 'tween.add_hint'],
    ['volume down', 'clip.volumeDown'],
    ['canvas size', 'image.canvasSize'],
  ] as const) assert.equal(rankCommands(commands, query, 1)[0]?.id, id, query);
  assert.deepEqual(rankCommands(commands.filter(command => command.id !== 'audio.dynamics'), 'compressor', 3), []);
});

const pinned = {
  anicraft: '0.3.0.json',
  filmcraft: '0.21.1.json',
  soundcraft: '0.21.0.json',
  photocraft: '0.24.6.json',
  deckcraft: '0.20.0.json',
  texturecraft: '0.7.4.json',
};
const pinnedCatalog = (name: keyof typeof pinned): readonly SearchableCommand[] =>
  JSON.parse(readFileSync(new URL(`../../../features/${name}/catalog/${pinned[name]}`, import.meta.url), 'utf8')).commands;

for (const [name, examples] of [
  ['anicraft', [['add a new frame', 'timeline.insert_frame'], ['new frame', 'timeline.insert_frame']]],
  ['filmcraft', [
    ['split a clip at the playhead', 'timeline.razor'], ['razor', 'timeline.razor'],
    ['razor audio', 'timeline.razor'], ['razor video', 'timeline.razor'],
    ['go to selected clip end', 'playhead.selectedClipEnd'],
    ['insert video', 'source.insert'], ['insert audio', 'source.insert'],
    ['slow down a clip', 'clip.speedDuration'], ['equalizer', 'essentialSound.set'],
  ]],
  ['soundcraft', [['add clip effects', 'clip.effects_set'], ['add an effect to a clip', 'clip.effects_set']]],
  ['photocraft', [['add blur', 'filter.blur.blur'], ['add a color stop', 'gradient.presets.stop']]],
  ['deckcraft', [['add transition', 'transition.set'], ['insert transition', 'transition.set'], ['new transition', 'transition.set']]],
  ['texturecraft', [['add stroke', 'tool.stroke']]],
] as const) {
  test(`editor commands match the requested subjects and actions in ${name}`, () => {
    const catalog = pinnedCatalog(name);
    for (const [query, id] of examples) assert.equal(rankCommands(catalog, query, 1)[0]?.id, id, query);
  });
}
