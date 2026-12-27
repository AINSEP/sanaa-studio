import assert from 'node:assert/strict';
import test from 'node:test';
import { monoBounce, monoBus } from '../src/adapters/soundcraft/mono.js';

const track = {
  id: 2, kind: 'audio', format: 'Mono', output: 'Main', pan: [0], surround: null,
  sends: [] as unknown[], inserts: [] as unknown[], automation: [] as { param: string }[],
};
const session = { main_format: 'Stereo', busses: [] as unknown[], sources: [{ channels: 1 }], tracks: [track] };
type Step = { command: string; params: Readonly<Record<string, unknown>> };

async function run(mix: object, given: Record<string, unknown> = {}) {
  const steps: Step[] = [];
  const commands = {
    redact: (text: string) => text,
    async command(step: Step) {
      steps.push(step);
      return step.command === 'session.inspect' ? JSON.stringify(mix) : '{}';
    },
  };
  return { params: await monoBounce({ commands, params: { path: 'mix.wav', ...given } }), steps };
}

const withTrack = (change: object) => ({ ...session, tracks: [{ ...track, ...change }] });
const routed = (steps: Step[]) => steps.some(step => step.command === 'track.output');

test('a centred mono sound is bounced from a mono bus at unity', async () => {
  const { params, steps } = await run(session);
  assert.deepEqual(params, { path: 'mix.wav', source: monoBus });
  assert.deepEqual(steps.slice(1), [
    { command: 'setup.io', params: { action: 'create_bus', name: monoBus, format: 'mono' } },
    { command: 'track.output', params: { tracks: [2], output: monoBus } },
    { command: 'mix.send', params: { track: 2, slot: 0, bus: monoBus, level_db: 0 } },
    { command: 'mix.pan', params: { tracks: [2], pan: -1 } },
    { command: 'mix.send_level', params: { track: 2, slot: 0, pan: -1 } },
  ]);
});

test('stereo sounds, panned tracks and mixes of several tracks are bounced as they were', async () => {
  const mixes = {
    stereoSource: { ...session, sources: [{ channels: 2 }] },
    stereoTrack: withTrack({ format: 'Stereo', pan: [-1, 1] }),
    panned: withTrack({ pan: [-0.5] }),
    surround: withTrack({ surround: { x: 0.5 } }),
    panAutomation: withTrack({ automation: [{ param: 'pan' }] }),
    send: withTrack({ sends: [{ bus: 'Verb' }] }),
    busOutput: withTrack({ output: 'Verb' }),
    bus: { ...session, busses: [{ name: 'Verb' }] },
    twoTracks: { ...session, tracks: [track, { ...track, id: 4 }] },
    surroundMain: { ...session, main_format: '5.1' },
    unreadable: { operation: 'session.inspect' },
  };
  for (const [name, mix] of Object.entries(mixes)) {
    const { params, steps } = await run(mix);
    assert.deepEqual(params, { path: 'mix.wav' }, name);
    assert.equal(steps.length, 1, name);
  }
});

test('a named bus or fold-down is left as asked', async () => {
  for (const params of [{ source: 'Verb' }, { fold_down: 'stereo' }]) {
    const result = await run(session, params);
    assert.deepEqual(result.params, { path: 'mix.wav', ...params });
    assert.deepEqual(result.steps, []);
  }
  assert.ok(routed((await run(session, { source: ' Main ' })).steps));
});

test('plug-ins and their automation do not stop a mono sound staying mono', async () => {
  const mix = withTrack({ inserts: [{ plugin: 'auto_pan', slot: 0 }], automation: [{ param: 'volume' }, { param: 'insert A gain' }] });
  assert.ok(routed((await run(mix)).steps));
});
