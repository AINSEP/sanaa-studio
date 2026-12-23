import assert from 'node:assert/strict';
import test from 'node:test';
import { removeFont } from '../src/approval-subjects.js';

test('removing a font names it, or says it could not be looked up', async () => {
  assert.deepEqual(await removeFont({ find: () => ({ name: 'Inter' }) as never }, { id: 'font-1' }),
    { sentence: 'Remove the font {font} from Studio?', values: { font: 'Inter' }, covers: ['id'] });
  assert.deepEqual(await removeFont({ find: async () => undefined }, { id: 'font-1' }),
    { sentence: 'Remove a font that could not be looked up (ID {id})?', values: { id: 'font-1' }, covers: [] });
});
