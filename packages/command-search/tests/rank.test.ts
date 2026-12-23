import assert from 'node:assert/strict';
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
