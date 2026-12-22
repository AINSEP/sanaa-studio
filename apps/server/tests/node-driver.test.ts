import assert from 'node:assert/strict';
import test from 'node:test';
import { openNodeSqlite } from '../src/adapters/sql/node-driver.js';

test('a failed nested transaction undoes its own work and leaves the outer one open', () => {
  const db = openNodeSqlite(':memory:');
  db.exec('CREATE TABLE item (name TEXT)');
  const add = (name: string) => db.prepare('INSERT INTO item VALUES (?)').run(name);
  const names = () => db.prepare('SELECT name FROM item ORDER BY rowid').all().map(row => (row as { name: string }).name);
  const kept = db.transaction(() => { add('kept'); });
  const dropped = db.transaction(() => { add('dropped'); throw new Error('inner failure'); });

  db.transaction(() => {
    add('outer');
    kept();
    assert.throws(dropped, { message: 'inner failure' });
    assert.equal(db.inTransaction, true);
    add('after');
  }).immediate();

  assert.deepEqual(names(), ['outer', 'kept', 'after']);
  assert.equal(db.inTransaction, false);
  db.close();
});
