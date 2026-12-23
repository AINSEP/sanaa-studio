import assert from 'node:assert/strict';
import test from 'node:test';
import { deleteBrand } from '../src/approval-subjects.js';

test('deleting a brand kit names it, or says it could not be looked up', async () => {
  assert.deepEqual(await deleteBrand({ get: async () => ({ name: 'Summer' }) as never }, { id: 'kit-1' }),
    { sentence: 'Delete the brand kit {brand}?', values: { brand: 'Summer' }, covers: ['id', 'revision'] });
  assert.deepEqual(await deleteBrand({ get: async (): Promise<never> => { throw new Error('gone'); } }, { id: 'kit-1' }),
    { sentence: 'Delete a brand kit that could not be looked up (ID {id})?', values: { id: 'kit-1' }, covers: [] });
});
