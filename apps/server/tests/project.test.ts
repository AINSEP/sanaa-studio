import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { exampleId, linkedAsset, project } from '@sanaa/contracts';
import { cut } from '../../../features/project/testing/fixture.js';
import { compose } from '../src/composition/index.js';

test('project import, reload and export use isolated SQLite and never fetch references', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-project-'));
  const input = { root, path: '', parentPid: process.pid, pid: process.pid, windows: false };
  let host = await compose(input);
  try {
    const result = await host.dispatcher.call({ id: 'project.import', input: { id: exampleId, text: JSON.stringify(cut) } }, 'owner');
    assert.ok(result.ok);
    const saved = project.parse(result.value);
    assert.equal(linkedAsset(saved.document.tracks[0]!.items[1]!.metadata), undefined);
    await host.close();
    host = await compose(input);
    const after = await host.dispatcher.call({ id: 'project.get', input: { id: exampleId } }, 'agent');
    assert.deepEqual(after, { ok: true, value: saved });
    const stale = await host.dispatcher.call({ id: 'project.clip.link',
      input: { id: exampleId, track: 0, item: 1, assetId: null, revision: 1 } }, 'owner');
    assert.ok(!stale.ok && stale.code === 'conflict');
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
