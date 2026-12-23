import assert from 'node:assert/strict';
import test from 'node:test';
import { trashAsset } from '../src/approval-subjects.js';
import { clearCache } from '../src/cache/approval-subjects.js';

test('trashing a Library file names it, or says it could not be looked up', async () => {
  assert.deepEqual(await trashAsset({ get: async () => ({ name: 'sunset.png' }) as never }, { id: 'asset-1' }),
    { sentence: 'Move the Library file {file} to the trash?', values: { file: 'sunset.png' }, covers: ['id'] });
  assert.deepEqual(await trashAsset({ get: async (): Promise<never> => { throw new Error('gone'); } }, { id: 'asset-1' }),
    { sentence: 'Move a Library file that could not be looked up to the trash (ID {id})?', values: { id: 'asset-1' }, covers: [] });
});

test('clearing the cache says whether all of it goes', () => {
  assert.equal(clearCache({ kind: 'all' }).sentence, 'Clear all cached media files?');
  assert.deepEqual(clearCache({ kind: 'thumbnails' }),
    { sentence: 'Clear this part of the media cache: {kind}?', values: { kind: 'thumbnails' }, covers: ['kind'] });
});
