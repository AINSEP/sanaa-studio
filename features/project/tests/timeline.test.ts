import assert from 'node:assert/strict';
import test from 'node:test';
import { exactTime, exampleId, linkedAsset, timeFraction, trackTimes, type Project, type ProjectDocument } from '@sanaa/contracts';
import { otio } from '@sanaa/project-formats';
import { captions } from '@sanaa/project-formats/captions';
import { emptyHistory, historyActions, remember } from '../src/history.js';
import { createProjectRepo } from '../src/adapters/sql/repo.js';
import { migrations } from '../index.js';
import { testDatabase } from '../../../development/test-support/sql.js';
import { renderPlan } from '../src/render/plan.js';
import * as edit from '../src/timeline/edit.js';
import { rescale } from '../src/timeline/time.js';
import { createProjects } from '../testing/index.js';
import { cut } from '../testing/fixture.js';

const id = exampleId;
const at = (value: number, rate = 24) => ({ value, rate });
const invalid = { code: 'invalid_input' };

function fixture() {
  const document = otio.read(JSON.stringify(cut));
  const clip = document.tracks[0]?.items[1];
  assert.ok(clip?.kind === 'clip');
  clip.range = { start: at(24), duration: at(48) };
  clip.metadata = { ...clip.metadata, sanaa: { assetId: id } };
  return document;
}

function segments(document: ProjectDocument, track = 0) {
  assert.deepEqual(otio.read(otio.write(document)), document);
  return document.tracks[track]?.items.map(item => [item.kind, item.range.duration.value]);
}

test('add consumes gaps, appends with a spacer and refuses occupied ranges', () => {
  const document = fixture();
  const input = { document, track: 0, assetId: id, sourceStart: at(0), duration: at(6) };
  const added = edit.addClip({ ...input, at: at(3) });
  assert.deepEqual(segments(added), [['gap', 3], ['clip', 6], ['gap', 3], ['clip', 48]]);
  assert.equal(linkedAsset(added.tracks[0]?.items[1]?.metadata ?? {}), id);
  assert.deepEqual(segments(edit.addClip({ ...input, at: at(60) })), [['gap', 12], ['clip', 48], ['clip', 6]]);
  assert.deepEqual(segments(edit.addClip({ ...input, at: at(66) })), [['gap', 12], ['clip', 48], ['gap', 6], ['clip', 6]]);
  assert.throws(() => edit.addClip({ ...input, at: at(10) }), invalid);
  assert.throws(() => edit.addClip({ ...input, at: at(12) }), invalid);
  assert.throws(() => edit.addClip({ ...input, at: at(1, 25) }), /whole frame/);
  assert.throws(() => edit.addClip({ ...input, at: at(0), media: { name: 'Short', availableRange: { start: at(0), duration: at(4) } } }), /available media/);
  assert.deepEqual(segments(document), [['gap', 12], ['clip', 48]]);
});

test('moves leave a source gap, allow overlapping the old position and refuse crossing track kinds', () => {
  const document = fixture();
  const from = { track: 0, item: 1 };
  assert.deepEqual(segments(edit.moveClip({ document, from, to: { track: 0, at: at(6) } })),
    [['gap', 6], ['clip', 48], ['gap', 6]]);
  assert.deepEqual(segments(edit.moveClip({ document, from, to: { track: 0, at: at(18) } })),
    [['gap', 12], ['gap', 6], ['clip', 48]]);
  assert.throws(() => edit.moveClip({ document, from, to: { track: 1, at: at(0) } }), invalid);
  const audio = edit.addTrack({ document, kind: 'Audio' });
  const seeded = edit.addClip({ document: audio, track: 1, at: at(0), assetId: id, sourceStart: at(0), duration: at(12) });
  const moved = edit.moveClip({ document: seeded, from: { track: 1, item: 0 }, to: { track: 2, at: at(0) } });
  assert.deepEqual(segments(moved, 1), [['gap', 12]]);
  assert.deepEqual(segments(moved, 2), [['clip', 12]]);
});

test('trim adjusts the adjacent gap and keeps the next clip at its original position', () => {
  const document = fixture();
  const input = { document, track: 0, item: 1 };
  const start = edit.trimClip({ ...input, edge: 'start', at: at(18) });
  assert.deepEqual(segments(start), [['gap', 18], ['clip', 42]]);
  assert.deepEqual(start.tracks[0]?.items[1]?.range.start, at(30));
  assert.deepEqual(segments(edit.trimClip({ ...input, edge: 'start', at: at(0) })), [['clip', 60]]);
  const right = edit.trimClip({ ...input, edge: 'end', at: at(54) });
  assert.deepEqual(segments(right), [['gap', 12], ['clip', 42], ['gap', 6]]);
  assert.deepEqual(segments(edit.trimClip({ ...input, document: right, edge: 'end', at: at(60) })), [['gap', 12], ['clip', 48]]);
  assert.throws(() => edit.trimClip({ ...input, document: right, edge: 'end', at: at(61) }), /adjacent gap/);
  assert.throws(() => edit.trimClip({ ...input, edge: 'end', at: at(12) }), invalid);
});

test('split preserves source continuity and the edited result is accepted by Task D', () => {
  const input = { document: fixture(), track: 0, item: 1 };
  const document = edit.splitClip({ ...input, at: at(36) });
  assert.deepEqual(segments(document), [['gap', 12], ['clip', 24], ['clip', 24]]);
  assert.deepEqual(document.tracks[0]?.items[2]?.range.start, at(48));
  const plan = renderPlan({ project: { document, revision: 1, id }, preset: 'landscape-720p', burnCaptions: false });
  assert.deepEqual(plan.duration, at(60));
  for (const value of [12, 60]) assert.throws(() => edit.splitClip({ ...input, at: at(value) }), invalid);
  assert.throws(() => edit.splitClip({ ...input, item: 0, at: at(6) }), invalid);
});

test('ripple and gap deletes differ, and track edits enforce the render and format limits', () => {
  const document = fixture();
  const input = { document, track: 0, item: 1 };
  assert.deepEqual(segments(edit.deleteClip({ ...input, mode: 'ripple' })), [['gap', 12]]);
  assert.deepEqual(segments(edit.deleteClip({ ...input, mode: 'gap' })), [['gap', 12], ['gap', 48]]);
  assert.throws(() => edit.deleteClip({ ...input, item: 0, mode: 'gap' }), invalid);
  assert.throws(() => edit.addTrack({ document, kind: 'Video' }), /one Video track/);
  assert.throws(() => edit.removeTrack({ document, track: 99 }), { code: 'not_found' });
  const added = edit.addTrack({ document, kind: 'Audio', at: 0 });
  assert.equal(added.tracks[0]?.kind, 'Audio');
  assert.deepEqual(segments(added), []);
  const removed = edit.removeTrack({ document: added, track: 0 });
  assert.deepEqual(segments(removed), [['gap', 12], ['clip', 48]]);
  assert.deepEqual(removed, document);
  const many = { ...added, tracks: Array.from({ length: 240 }, () => added.tracks[0]).filter(track => track !== undefined) };
  assert.throws(() => edit.addTrack({ document: many, kind: 'Audio' }), /format limits/);
});

test('editing refuses a track whose cumulative duration would overflow the render format', () => {
  assert.throws(() => edit.addClip({ document: fixture(), track: 0, at: at(1e12), assetId: id,
    sourceStart: at(0), duration: at(24) }), /supported render duration/);
});

test('whole-frame rescaling uses exact decimal ratios and enforces the tolerance', () => {
  assert.deepEqual(rescale(at(15, 30), 24), at(12));
  const ntsc = 30000 / 1001;
  assert.deepEqual(rescale(at(30000, ntsc), 30), at(30030, 30));
  assert.deepEqual(rescale(at(2.0000005), 24), at(2));
  assert.throws(() => rescale(at(2.000002), 24), invalid);
});

test('edits stay exact when the clip and project use different frame rates', () => {
  // The unchanged OTIO file: a 24 fps project, a 12-frame gap and a 60-frame clip at 30000/1001 fps, 2.002 s long.
  const document = otio.read(JSON.stringify(cut));
  const ntsc = 30000 / 1001;
  const input = { document, track: 0, item: 1 };
  const ranges = (result: ProjectDocument) => {
    segments(result);
    return result.tracks[0]?.items.map(item => item.kind === 'clip' ? [item.range.start, item.range.duration] : item.range.duration);
  };
  const split = edit.splitClip({ ...input, at: at(36) });
  assert.deepEqual(ranges(split), [at(12), [at(30, ntsc), at(24)], [at(2001, 1000), at(501, 500)]]);
  assert.deepEqual(trackTimes(split.tracks[0]?.items ?? []).at(-1)?.end, timeFraction(at(1251, 500)));
  assert.deepEqual(ranges(edit.trimClip({ ...input, edge: 'start', at: at(18) })), [at(18), [at(1251, 1000), at(219, 125)]]);
  assert.deepEqual(ranges(edit.trimClip({ ...input, edge: 'end', at: at(48) })), [at(12), [at(30, ntsc), at(36)], at(251, 500)]);
  assert.deepEqual(ranges(edit.moveClip({ document, from: { track: 0, item: 1 }, to: { track: 0, at: at(24) } })),
    [at(12), at(12), [at(30, ntsc), at(60, ntsc)]]);
  assert.deepEqual(ranges(edit.addClip({ document, track: 0, at: at(62), assetId: id, sourceStart: at(0), duration: at(6) })),
    [at(12), [at(30, ntsc), at(60, ntsc)], at(61, 750), [at(0), at(6)]]);
});

test('derived times use whole frames when they can and refuse what the format cannot hold exactly', () => {
  const ntsc = 30000 / 1001;
  const frame = { numerator: 1001n, denominator: 30000n };
  assert.deepEqual(timeFraction(at(1, ntsc)), frame);
  assert.deepEqual(exactTime(frame, { project: 24, own: ntsc }), at(1, ntsc));
  assert.deepEqual(exactTime(timeFraction(at(1, 2)), { project: 24, own: ntsc }), at(12));
  assert.throws(() => exactTime({ numerator: 3_000_000_001n, denominator: 7_000_000_000n }, { project: 24, own: 24 }),
    /cannot be combined exactly/);
});

test('history bounds snapshots by count and UTF-8 bytes', () => {
  const document = fixture();
  const entry = (revision: Project['revision']) => ({ command: 'project.track.add' as const, revision, before: document, after: document });
  let history = emptyHistory();
  for (let revision = 1; revision <= 502; revision++) history = remember(history, entry(revision));
  assert.equal(history.past.length, 100);
  assert.equal(history.past[0]?.revision, 403);
  const large = { ...document, metadata: { text: 'é'.repeat(8_000_001) } };
  const latest = { ...entry(503), before: large, after: large };
  const trimmed = remember(history, latest);
  assert.deepEqual(trimmed, emptyHistory());
});

test('a project edit larger than the history budget saves without an undo step', async t => {
  const db = await testDatabase(migrations);
  t.after(() => db.close());
  const projects = createProjectRepo(db.port);
  const initial = { ...fixture(), metadata: { text: 'é'.repeat(8_000_001) } };
  assert.ok(await projects.insert({ id, revision: 0, document: initial }));
  const service = createProjects({ projects, format: otio, captionFormat: captions,
    media: { available: async () => false, requireAsset: async () => assert.fail('No asset needed') },
    render: { start: async () => assert.fail('No render needed') } });
  const edited = await service.timeline.addTrack({ id, revision: 0, kind: 'Audio' });
  assert.equal(edited.revision, 1);
  assert.deepEqual(await service.get({ id }), edited);
  assert.deepEqual(edited.document.tracks.slice(0, -1), initial.tracks);
  assert.equal(edited.document.tracks.at(-1)?.kind, 'Audio');
  assert.deepEqual(edited.document.tracks.at(-1)?.items, []);
  assert.equal(edited.document.metadata.text, initial.metadata.text);
  assert.deepEqual(await projects.history(id), emptyHistory());
  await assert.rejects(service.history.step({ id, revision: 1, direction: 'undo' }), { code: 'not_found' });
});

test('extending a clip consumes adjoining gaps from the clip outward', () => {
  const document = fixture();
  const track = document.tracks[0];
  const gap = track?.items[0];
  assert.ok(track && gap?.kind === 'gap');
  track.items.splice(1, 0, { ...gap, range: { ...gap.range, duration: at(3) } });
  const result = edit.trimClip({ document, track: 0, item: 2, edge: 'start', at: at(8) });
  assert.deepEqual(segments(result), [['gap', 8], ['clip', 55]]);
  assert.deepEqual(result.tracks[0]?.items[1]?.range.start, at(17));
});

test('an imported timeline past a render limit can be trimmed back but not pushed further', () => {
  const document = fixture();
  const [video] = document.tracks;
  assert.ok(video);
  const tracks = ['A', 'B', 'C'].map(name => ({ ...video, name }));
  const imported = { ...document, tracks };
  const two = edit.removeTrack({ document: imported, track: 0 });
  assert.deepEqual(two.tracks, tracks.slice(1));
  assert.deepEqual(edit.removeTrack({ document: two, track: 0 }).tracks, tracks.slice(2));
  assert.equal(edit.addTrack({ document: imported, kind: 'Audio' }).tracks.length, 4);
  const deleted = edit.deleteClip({ document: imported, track: 0, item: 1, mode: 'gap' });
  assert.deepEqual(deleted.tracks.slice(1), tracks.slice(1));
  assert.equal(deleted.tracks[0]?.items[1]?.kind, 'gap');
  assert.throws(() => edit.addTrack({ document: imported, kind: 'Video' }), /one Video track/);
});

test('a malformed old clip can be listed, but cannot be restored', async t => {
  const db = await testDatabase(migrations);
  t.after(() => db.close());
  const repo = createProjectRepo(db.port);
  const current = { id, revision: 1, document: fixture() };
  assert.ok(await repo.insert(current));
  const damaged = fixture();
  damaged.tracks[0]!.items[1]!.range.duration.value = -1;
  const edit = { command: 'project.track.add', revision: 1, before: damaged, after: current.document };
  await db.port.query({ text: 'UPDATE projects SET history = ? WHERE id = ?',
    args: [JSON.stringify({ past: [edit], future: [] }), id] });
  const actions = historyActions(repo, async (input, update) => {
    const saved = await repo.get(input.id);
    assert.ok(saved);
    const history = await repo.history(saved.id, input.revision);
    const result = await update({ document: saved.document, revision: saved.revision, history });
    const next = { ...saved, document: result.document, revision: saved.revision + 1 };
    assert.ok(await repo.commit({ next, expected: saved.revision, history: result.history }));
    return next;
  });
  assert.deepEqual((await actions.list({ id })).undo, [{ command: 'project.track.add', revision: 1 }]);
  await assert.rejects(actions.step({ id, revision: 1, direction: 'undo' }), /saved project history is damaged/);
  assert.deepEqual(await repo.get(id), current);
  assert.deepEqual((await repo.history(id)).past, [edit]);
});
