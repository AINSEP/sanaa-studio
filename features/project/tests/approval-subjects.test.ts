import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteClip, deleteProject, removeTrack } from '../src/approval-subjects.js';

const track = { name: 'Main', items: [{ kind: 'clip', name: 'Waves', reference: { name: 'waves.mp4' } }, { kind: 'gap' }] };
const projects = { get: async () => ({ revision: 4, document: { name: 'Beach trip', tracks: [track] } }) as never };
const missing = { get: async (): Promise<never> => { throw new Error('gone'); } };
const change = { id: 'project-1', revision: 4 };

test('deleting a project, a clip or a track names what goes', async () => {
  assert.deepEqual(await deleteProject(projects, change),
    { sentence: 'Delete the video project {project}?', values: { project: 'Beach trip' }, covers: ['id', 'revision'] });
  const clip = await deleteClip(projects, { ...change, track: 0, item: 0, mode: 'ripple' });
  assert.equal(clip.sentence, 'Delete the clip {clip} from track {track} of the video project {project}, and close the gap?');
  assert.deepEqual(clip.values, { clip: 'Waves', track: 1, project: 'Beach trip' });
  const gap = await deleteClip(projects, { ...change, track: 0, item: 0, mode: 'gap' });
  assert.equal(gap.sentence, 'Delete the clip {clip} from track {track} of the video project {project}, and leave a gap?');
  const removed = await removeTrack(projects, { ...change, track: 0 });
  assert.equal(removed.sentence, 'Remove track {number}, named {track}, from the video project {project}, with everything on it (clips: {clips})?');
  assert.deepEqual(removed.values, { number: 1, track: 'Main', clips: 1, project: 'Beach trip' });
});

test('a missing record, a changed revision or a position with no clip covers nothing and shows the ID', async () => {
  const unread = [
    await deleteProject(missing, change),
    await deleteClip(projects, { ...change, revision: 3, track: 0, item: 0, mode: 'gap' }),
    await deleteClip(projects, { ...change, track: 0, item: 1, mode: 'gap' }),
    await removeTrack(projects, { ...change, revision: 3, track: 0 }),
  ];
  for (const subject of unread) {
    assert.match(subject.sentence, /could not be looked up \(.*ID \{id\}\)/);
    assert.deepEqual([subject.values, subject.covers], [{ id: 'project-1' }, []]);
  }
});
