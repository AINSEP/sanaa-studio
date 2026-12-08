import assert from 'node:assert/strict';
import type { Entity, Records } from '@sanaa/contracts';

export function memoryRecords<T extends Entity>(): Records<T> {
  const entries = new Map<string, T>();
  return {
    async get(id) { const value = entries.get(id); return value ? structuredClone(value) : undefined; },
    async list({ after = '', limit = 100 } = {}) {
      return [...entries.keys()].sort().filter(key => key > after).slice(0, limit).map(key => structuredClone(entries.get(key)!));
    },
    async insert(value) {
      if (entries.has(value.id)) return false;
      entries.set(value.id, structuredClone(value));
      return true;
    },
    async replace(value) {
      if (!entries.has(value.id)) return false;
      entries.set(value.id, structuredClone(value));
      return true;
    },
  };
}

export async function recordsContract<T extends Entity>(repo: Records<T>, first: T, second: T) {
  assert.equal(await repo.get(first.id), undefined, 'Uninitialized records are missing.');
  assert.equal(await repo.replace(first), false, 'Replacing a missing record does not insert it.');
  assert.equal(await repo.insert(second), true, 'The second key is added.');
  assert.equal(await repo.insert(first), true, 'The first key is added.');
  assert.equal(await repo.insert(first), false, 'Insert is single-winner on a request ID.');
  assert.deepEqual(await repo.list({ limit: 1 }), [first], 'The first page is ordered by stable ID.');
  assert.deepEqual(await repo.list({ after: first.id }), [second], 'A cursor continues after the previous ID.');
  const copy = await repo.get(first.id);
  assert.deepEqual(copy, first, 'Reads round-trip the validated record.');
  copy!.id = second.id;
  assert.deepEqual(await repo.get(first.id), first, 'Reading a record does not expose mutable storage.');
  assert.equal(await repo.replace(first), true, 'Replacing a record reports success.');
}
