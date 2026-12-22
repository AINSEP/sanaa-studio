import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoopObservabilityPort } from '@jini-ai/core/contracts/observability';
import { openDatabase } from '../src/adapters/sql/database.js';
import { migrations } from '../src/composition/index.js';

test('each query is recorded once, by operation and table, with no value from it', async () => {
  const ended: unknown[] = [];
  const observability = { ...createNoopObservabilityPort({}), trackDbQuery: () => ({ run: <T>(work: () => T) => work(), end: (outcome: unknown) => { ended.push(outcome); } }) };
  const db = await openDatabase({ path: ':memory:', migrations, observability });
  try {
    assert.deepEqual(ended, []);
    const secret = 'secret-value-71f3';
    await db.port.query({ text: 'INSERT INTO studio_modules (id, installed) VALUES (?, ?)', args: [secret, 1] });
    await db.port.query({ text: 'SELECT id FROM studio_modules WHERE id = ?', args: [secret] });
    assert.deepEqual(ended, [{ operation: 'insert', table: 'studio_modules' }, { operation: 'select', table: 'studio_modules' }]);
    await db.kernel.run(kernel => kernel.selectFrom('ai_chats').select('id').where('id', '=', secret).execute());
    assert.equal(ended.length, 3);
    assert.doesNotMatch(JSON.stringify(ended), /secret-value/);
  } finally {
    db.close();
  }
});
