import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { exampleId, linkedAsset, project, projectHistorySummary, projectTimelineEdits, type Project } from '@sanaa/contracts';
import { cut } from '../../../features/project/testing/fixture.js';
import { openDatabase } from '../src/adapters/sql/database.js';
import { compose, migrations } from '../src/composition/index.js';

test('project import, reload and export use isolated SQLite and never fetch references', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-project-'));
  const input = { root, path: '', parentPid: process.pid, pid: process.pid, windows: false };
  let host = await compose(input);
  try {
    const result = await host.dispatcher.call({ id: 'project.import', input: { id: exampleId, text: JSON.stringify(cut) } }, 'owner');
    assert.ok(result.ok);
    const saved = project.parse(result.value);
    const clip = saved.document.tracks[0]?.items[1];
    assert.ok(clip);
    assert.equal(linkedAsset(clip.metadata), undefined);
    await host.close();
    host = await compose(input);
    const after = await host.dispatcher.call({ id: 'project.get', input: { id: exampleId } }, 'agent');
    assert.deepEqual(after, { ok: true, value: saved });
    const stale = await host.dispatcher.call({ id: 'project.clip.link',
      input: { id: exampleId, track: 0, item: 1, assetId: null, revision: 1 } }, 'owner');
    assert.ok(!stale.ok && stale.code === 'conflict');
    const missing = await host.dispatcher.call({ id: 'project.clip.link',
      input: { id: exampleId, track: 0, item: 99, assetId: exampleId, revision: 0 } }, 'owner');
    assert.match(JSON.stringify(missing), /project clip does not exist/, 'The clip is checked before the Library.');
    const exported = await host.dispatcher.call({ id: 'project.export', input: { id: exampleId } }, 'owner');
    assert.ok(exported.ok && JSON.stringify(exported.value).includes('file:///not/a/real/clip.mov'));
  } finally { await host.close(); await rm(root, { force: true, recursive: true }); }
});

test('caption replacement is explicit, uses revision checks and travels in an OTIO round trip', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-caption-'));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
  const call = (id: string, input: object) => host.dispatcher.call({ id, input }, 'owner');
  try {
    const id = exampleId;
    const created = await call('project.import', { id, text: JSON.stringify(cut) });
    assert.ok(created.ok);
    const input = { id, revision: 0, kind: 'srt', text: '1\n00:00:01,001 --> 00:00:03,502\nA cue\n' };
    assert.equal((await call('project.caption.import', input)).ok, false);
    const saved = await call('project.caption.import', { ...input, replace: true });
    assert.ok(saved.ok);
    assert.deepEqual(project.parse(saved.value).document.metadata.sanaa, {
      captions: { version: 1, cues: [{ startMs: 1001, endMs: 3502, text: 'A cue' }] },
    });
    const stale = await call('project.caption.update', { id, revision: 0, cues: [] });
    assert.ok(!stale.ok && stale.code === 'conflict');
    const exported = await call('project.export', { id });
    assert.ok(exported.ok);
    const { text } = exported.value as { text: string };
    const copiedId = '5cf28700-37cb-4e70-822a-10441244b7cd';
    const copied = await call('project.import', { id: copiedId, text });
    assert.ok(copied.ok);
    const vtt = await call('project.caption.export', { id: copiedId, kind: 'vtt' });
    assert.deepEqual(vtt, { ok: true, value: { text: 'WEBVTT\n\n00:00:01.001 --> 00:00:03.502\nA cue\n' } });
  } finally { await host.close(); await rm(root, { force: true, recursive: true }); }
});

const assetId = '27c184c8-e051-4532-9a01-d7f8599f9e34';
const at = (value: number) => ({ value, rate: 24 });
type Host = Awaited<ReturnType<typeof compose>>;

async function projectCall(host: Host, id: string, input: object) {
  const result = await host.dispatcher.call({ id, input }, 'owner');
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

async function timelineEdits(host: Host) {
  const id = exampleId;
  const staged = await host.files.stage(Buffer.from('0000ftypisom'));
  await host.library.import({ ...staged, id: assetId, name: 'Shot.mp4', folderId: null });
  const original = { ...cut, tracks: { ...cut.tracks, children: [] } };
  let current = project.parse(await projectCall(host, 'project.import', { id, text: JSON.stringify(original) }));
  for (const name of [...projectTimelineEdits, 'project.history.list', 'project.history.step']) assert.ok(host.tools.tools.has(name), name);
  for (const [tool, input] of [
    ['project.track.add', { kind: 'Video' }],
    ['project.track.add', { kind: 'Audio' }],
    ['project.clip.add', { track: 0, at: at(0), assetId, sourceStart: at(24), duration: at(24) }],
    ['project.clip.move', { from: { track: 0, item: 0 }, to: { track: 0, at: at(24) } }],
    ['project.clip.trim', { track: 0, item: 1, edge: 'end', at: at(42) }],
    ['project.clip.split', { track: 0, item: 1, at: at(36) }],
    ['project.clip.delete', { track: 0, item: 2, mode: 'ripple' }],
    ['project.track.remove', { track: 1 }],
  ] as const) {
    const next = project.parse(await projectCall(host, tool, { ...input, id, revision: current.revision }));
    assert.equal(next.revision, current.revision + 1);
    current = next;
  }
  return current;
}

async function checkHistory(host: Host, current: Project) {
  const id = current.id;
  const list = async () => projectHistorySummary.parse(await projectCall(host, 'project.history.list', { id }));
  assert.equal((await list()).undo[0]?.command, 'project.track.remove');
  const undo = project.parse(await projectCall(host, 'project.history.step', { id, revision: current.revision, direction: 'undo' }));
  assert.equal(undo.revision, current.revision + 1);
  assert.equal(undo.document.tracks.length, 2);
  const redo = project.parse(await projectCall(host, 'project.history.step', { id, revision: undo.revision, direction: 'redo' }));
  assert.equal(redo.revision, undo.revision + 1);
  assert.deepEqual(redo.document, current.document);
  const again = project.parse(await projectCall(host, 'project.history.step', { id, revision: redo.revision, direction: 'undo' }));
  assert.equal((await list()).redo.length, 1);
  const results = await Promise.all(['project.caption.update', 'project.track.remove'].map(tool =>
    host.dispatcher.call({ id: tool, input: tool === 'project.caption.update' ?
      { id, revision: again.revision, cues: [] } : { id, revision: again.revision, track: 1 } }, 'owner')));
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.equal(results.filter(result => !result.ok && result.code === 'conflict').length, 1);
  assert.equal((await list()).redo.length, 0);
  const currentState = project.parse(await projectCall(host, 'project.get', { id }));
  const unavailable = await host.dispatcher.call({ id: 'project.history.step', input: { id, revision: currentState.revision, direction: 'redo' } }, 'owner');
  assert.ok(!unavailable.ok && unavailable.code === 'not_found');
  const stale = await host.dispatcher.call({ id: 'project.clip.add', input: {
    id, revision: 0, track: 0, at: at(0), assetId, sourceStart: at(0), duration: at(12),
  } }, 'owner');
  assert.ok(!stale.ok && stale.code === 'conflict');
}

test('timeline tools and history use the same SQLite compare-and-swap across restarts', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-timeline-'));
  const options = { root, path: '', parentPid: process.pid, pid: process.pid, windows: false };
  let host = await compose(options);
  try {
    const current = await timelineEdits(host);
    await host.close();
    host = await compose(options);
    await checkHistory(host, current);
  } finally { await host.close(); await rm(root, { force: true, recursive: true }); }
});

async function seedLegacyProject(root: string, saved: Project) {
  const index = migrations.findIndex(migration => migration.id === '0012_project_history');
  assert.ok(index > 0);
  const db = await openDatabase({ path: resolve(root, 'studio.sqlite'), migrations: migrations.slice(0, index) });
  try {
    const { rows } = await db.port.query({ text: "SELECT name FROM pragma_table_info('projects') WHERE name = 'history'" });
    assert.deepEqual(rows, []);
    await db.port.query({ text: 'INSERT INTO projects (id, revision, name, payload) VALUES (?, ?, ?, ?)',
      args: [saved.id, saved.revision, saved.document.name, JSON.stringify(saved)] });
  } finally { db.close(); }
}

test('a pre-0012 project upgrades with empty history and supports edit, undo and redo', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-project-upgrade-'));
  try {
    const saved = project.parse({ id: exampleId, revision: 7, document: {
      name: 'Legacy cut', metadata: {}, globalStart: null, stack: { name: '', metadata: {}, markers: [] }, tracks: [],
    } });
    await seedLegacyProject(root, saved);
    const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
    try { await checkUpgradedProject(host, saved); } finally { await host.close(); }
  } finally { await rm(root, { force: true, recursive: true }); }
});

async function checkUpgradedProject(host: Host, saved: Project) {
  const { id, revision } = saved;
  const call = (tool: string, input: object = {}) => projectCall(host, tool, { id, ...input });
  assert.deepEqual(await call('project.get'), saved);
  const history = projectHistorySummary.parse(await call('project.history.list'));
  assert.deepEqual(history.undo, []);
  assert.deepEqual(history.redo, []);

  const edited = project.parse(await call('project.track.add', { revision, kind: 'Video' }));
  assert.equal(edited.revision, revision + 1);
  assert.equal(edited.document.tracks[0]?.kind, 'Video');
  const undone = project.parse(await call('project.history.step', { revision: edited.revision, direction: 'undo' }));
  assert.deepEqual(undone, { ...saved, revision: revision + 2 });
  const redone = project.parse(await call('project.history.step', { revision: undone.revision, direction: 'redo' }));
  assert.deepEqual(redone, { ...edited, revision: revision + 3 });
  assert.deepEqual(await call('project.get'), redone);
}

test('missing video and audio clips relink to Library assets and undo restores the missing reference', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-relink-'));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
  try {
    await checkRelinking(host);
  } finally { await host.close(); await rm(root, { force: true, recursive: true }); }
});

async function checkRelinking(host: Host) {
  const call = (tool: string, input: object) => projectCall(host, tool, input);
  const [picture, sound] = cut.tracks.children;
  assert.ok(picture && sound);
  const fixture = { ...cut, tracks: { ...cut.tracks, children: [picture, { ...sound, children: picture.children }] } };
  const id = exampleId;
  const initial = project.parse(await call('project.import', { id, text: JSON.stringify(fixture) }));
  const video = { collection: 'project', id, revision: 0, track: 0, item: 1 };
  const audio = { ...video, track: 1 };
  const list = () => call('media.missing.list', {});
  const missing = (locator: object, kind: string, oldId: string | null = null) => ({
    ...locator, name: 'First shot', mediaKind: kind, assetId: oldId,
  });
  assert.deepEqual(await list(), { items: [missing(video, 'video'), missing(audio, 'audio')], next: undefined });

  const stagedVideo = await host.files.stage(Buffer.from('0000ftypisom'));
  const stagedAudio = await host.files.stage(Buffer.from('ID3\x04\0\0\0\0\0\0'));
  const soundId = 'fd04332b-b676-4a25-bd71-1a46fd6e67af';
  await host.library.import({ ...stagedVideo, id: assetId, name: 'Shot.mp4', folderId: null });
  await host.library.import({ ...stagedAudio, id: soundId, name: 'Sound.mp3', folderId: null });
  const wrongKind = await host.dispatcher.call({ id: 'media.relink', input: { ...video, assetId: soundId } }, 'owner');
  assert.ok(!wrongKind.ok && wrongKind.code === 'invalid_input');

  const updated = project.parse(await call('media.relink', { ...video, assetId }));
  assert.equal(linkedAsset(updated.document.tracks[0]!.items[1]!.metadata), assetId);
  assert.deepEqual(await list(), { items: [missing({ ...audio, revision: 1 }, 'audio')], next: undefined });
  const withSound = project.parse(await call('media.relink', { ...audio, revision: 1, assetId: soundId }));
  assert.equal(linkedAsset(withSound.document.tracks[1]!.items[1]!.metadata), soundId);
  const videoAsset = await host.library.get(assetId);
  await rm(host.library.locate(videoAsset).path);
  assert.deepEqual(await list(), { items: [missing({ ...video, revision: 2 }, 'video', assetId)], next: undefined });
  const undoneSound = project.parse(await call('project.history.step', { id, revision: 2, direction: 'undo' }));
  assert.deepEqual(undoneSound.document, updated.document);
  const undoneVideo = project.parse(await call('project.history.step', { id, revision: 3, direction: 'undo' }));
  assert.deepEqual(undoneVideo.document, initial.document);
}

test('project.create makes an empty video project that takes sound on its Audio track', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-create-'));
  context.after(() => rm(root, { force: true, recursive: true }));
  const host = await compose({ root, path: '', windows: false, parentPid: process.pid, pid: process.pid });
  try {
    const id = exampleId;
    const created = project.parse(await projectCall(host, 'project.create', { id, name: 'Teaser' }));
    assert.deepEqual([created.revision, created.document.globalStart], [0, null]);
    assert.deepEqual(created.document.tracks.map(track => [track.kind, track.items]), [['Video', []], ['Audio', []]]);
    assert.deepEqual(project.parse(await projectCall(host, 'project.create', { id, name: 'Teaser' })), created);
    for (const input of [{ id, name: 'Other' }, { id, name: 'Teaser', frameRate: 24 }]) {
      const conflict = await host.dispatcher.call({ id: 'project.create', input }, 'owner');
      assert.ok(!conflict.ok && conflict.code === 'conflict');
    }
    const film = project.parse(await projectCall(host, 'project.create', { id: randomUUID(), name: 'Film', frameRate: 24 }));
    assert.deepEqual(film.document.globalStart, { value: 0, rate: 24 });
    await checkAudioTrack(host, id);
  } finally { await host.close(); }
});

async function checkAudioTrack(host: Host, id: string) {
  const stage = async (bytes: string, name: string) =>
    host.library.import({ ...await host.files.stage(Buffer.from(bytes)), id: randomUUID(), name, folderId: null });
  const sound = await stage('ID3\x04\0\0\0\0\0\0', 'Sound.mp3');
  const video = await stage('0000ftypisom', 'Shot.mp4');
  const clip = { id, at: { value: 0, rate: 30 }, sourceStart: { value: 0, rate: 30 }, duration: { value: 30, rate: 30 } };
  for (const [track, code] of [[0, 'invalid_input'], [2, 'not_found']] as const) {
    const refused = await host.dispatcher.call({ id: 'project.clip.add', input: { ...clip, revision: 0, track, assetId: sound.id } }, 'owner');
    assert.ok(!refused.ok && refused.code === code, JSON.stringify(refused));
  }
  await projectCall(host, 'project.clip.add', { ...clip, revision: 0, track: 1, assetId: sound.id });
  const both = project.parse(await projectCall(host, 'project.clip.add',
    { ...clip, at: { value: 30, rate: 30 }, revision: 1, track: 1, assetId: video.id }));
  assert.deepEqual(both.document.tracks[1]?.items.map(item => linkedAsset(item.metadata)), [sound.id, video.id]);
}

test('project.delete needs the current revision and the owner\'s approval, and leaves the Library alone', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-delete-'));
  context.after(() => rm(root, { force: true, recursive: true }));
  const host = await compose({ root, path: '', windows: false, parentPid: process.pid, pid: process.pid });
  try {
    const id = exampleId;
    await projectCall(host, 'project.create', { id, name: 'Teaser' });
    await checkAudioTrack(host, id);
    const { revision } = project.parse(await projectCall(host, 'project.get', { id }));
    const assets = await host.library.list({ limit: 100 });
    const input = { id, revision };
    const asked = await host.dispatcher.call({ id: 'project.delete', input }, 'agent');
    assert.ok(!asked.ok && asked.code === 'approval_required', 'An agent cannot delete directly.');
    const [ticket] = await projectCall(host, 'studio.approvals.list', {}) as { id: string; tool: string }[];
    assert.equal(ticket?.tool, 'project.delete');
    const approved = await host.dispatcher.call({ id: 'project.delete', input, approval: ticket.id }, 'owner');
    assert.ok(approved.ok, JSON.stringify(approved));
    assert.deepEqual(approved.value, { id });
    assert.deepEqual(await projectCall(host, 'project.list', {}), []);
    assert.deepEqual(await host.library.list({ limit: 100 }), assets);
  } finally { await host.close(); }
});

test('retrying project creation after an edit preserves the saved project and its history', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-project-retry-'));
  context.after(() => rm(root, { force: true, recursive: true }));
  const options = { root, path: '', parentPid: process.pid, pid: process.pid, windows: false };
  const input = { id: exampleId, name: 'Teaser', frameRate: 24 };
  const first = await compose(options);
  let edited: unknown;
  try {
    await projectCall(first, 'project.create', input);
    edited = await projectCall(first, 'project.track.add', { id: input.id, revision: 0, kind: 'Audio' });
  } finally { await first.close(); }

  const reopened = await compose(options);
  try {
    assert.deepEqual(await projectCall(reopened, 'project.create', input), edited);
    const conflict = await reopened.dispatcher.call({ id: 'project.create', input: { ...input, frameRate: 30 } }, 'owner');
    assert.ok(!conflict.ok && conflict.code === 'conflict');
    assert.deepEqual(await projectCall(reopened, 'project.get', { id: input.id }), edited);
    const history = projectHistorySummary.parse(await projectCall(reopened, 'project.history.list', { id: input.id }));
    assert.deepEqual(history.undo.map(entry => entry.command), ['project.track.add']);
  } finally { await reopened.close(); }
});
