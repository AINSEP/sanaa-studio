import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId, project, Refusal } from '@sanaa/contracts';
import { mediaReferences } from '../src/composition/bridges/media-references.js';

test('a project deleted during the missing-media scan leaves the rest of the page and its cursor intact', async () => {
  const deleted = '5cf28700-37cb-4e70-822a-10441244b7cd';
  const name = 'Cut';
  const saved = project.parse({ id: exampleId, revision: 1, document: {
    name, metadata: {}, globalStart: null, stack: { name: '', metadata: {}, markers: [] }, tracks: [],
  } });
  const [scan] = mediaReferences({
    canvas: { list: async () => [], async boardMediaLinks() { throw new Error('Unexpected Canvas lookup.'); },
      async relink() { throw new Error('Unexpected Canvas relink.'); } },
    project: {
      list: async () => [{ id: saved.id, revision: saved.revision, name }, { id: deleted, revision: 0, name }],
      async get({ id }) {
        if (id === deleted) throw new Refusal('not_found', 'The project does not exist.');
        return saved;
      },
      async mediaLinks() { return [{ track: 0, item: 0, name: 'Footage', assetId: null, mediaKind: 'video', state: 'missing' }]; },
      async link() { throw new Error('Unexpected project relink.'); },
    },
  }).tools;
  assert.ok(scan);
  const cursor = { collection: 'project', after: deleted };
  const { run, input } = scan;
  assert.deepEqual(await run(input.parse({ cursor: { collection: 'project' }, limit: 2 })), {
    items: [{ collection: 'project', id: saved.id, revision: saved.revision,
      track: 0, item: 0, name: 'Footage', assetId: null, mediaKind: 'video' }],
    next: cursor,
  });
});
