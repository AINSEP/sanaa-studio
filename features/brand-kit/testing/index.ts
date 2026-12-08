import assert from 'node:assert/strict';
import { exampleId, type Brand } from '@sanaa/contracts';
import type { BrandRepo } from '../src/ports.js';

export function memoryBrandRepo(): BrandRepo {
  const rows = new Map<string, Brand>();
  let active: string | null = null;
  return {
    async get(id) { return structuredClone(rows.get(id)); },
    async list({ after = '', limit }) {
      return [...rows.keys()].sort().filter(id => id > after).slice(0, limit).map(id => structuredClone(rows.get(id)!));
    },
    async insert(value) {
      if (rows.has(value.id)) return false;
      rows.set(value.id, structuredClone(value));
      return true;
    },
    async replace(value, { revision }) {
      if (rows.get(value.id)?.revision !== revision) return false;
      rows.set(value.id, structuredClone(value));
      return true;
    },
    async remove({ id, revision }) {
      if (rows.get(id)?.revision !== revision) return false;
      if (active === id) active = null;
      return rows.delete(id);
    },
    async activeId() { return active; },
    async setActive(id) {
      if (id && !rows.has(id)) throw new Error('Unknown brand.');
      active = id;
    },
  };
}

export async function runBrandRepoContract(repo: BrandRepo) {
  const first = { id: exampleId, revision: 0, name: 'Field Notes', palette: [{ name: 'Pine', color: '#123456' }],
    logos: [], fonts: [], voice: 'Warm and clear.' };
  const second = { ...first, id: exampleId.slice(0, -1) + '2' };
  assert.equal(await repo.activeId(), null, 'No brand starts active.');
  assert.equal(await repo.insert(first), true, 'A brand can be published.');
  assert.equal(await repo.insert(first), false, 'Duplicate IDs cannot overwrite a kit.');
  assert.equal(await repo.insert(second), true, 'The library can contain independent brands.');
  assert.deepEqual(await repo.list({ after: first.id, limit: 2 }), [second], 'Listing respects the ID cursor.');
  await repo.setActive(first.id);
  assert.equal(await repo.activeId(), first.id, 'The active pointer is independent of listing.');
  const updated = { ...first, revision: 1, voice: 'Direct.' };
  assert.equal(await repo.replace(updated, { revision: 0 }), true, 'The matching revision can be updated.');
  assert.equal(await repo.remove({ id: first.id, revision: 0 }), false, 'A stale deletion cannot affect an updated kit.');
  assert.deepEqual(await repo.get(first.id), updated, 'A stale operation preserves the edited kit.');
  assert.equal(await repo.remove({ id: first.id, revision: 1 }), true, 'The reviewed revision can be deleted.');
  assert.equal(await repo.activeId(), null, 'Deleting the active kit clears the active pointer.');
}
