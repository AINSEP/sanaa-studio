import assert from 'node:assert/strict';
import test from 'node:test';
import { createSettingsStore } from '../src/adapters/sql/settings.js';

const accessFor = (rows: Record<string, string>) => createSettingsStore({
  sql: { query: async () => ({ rows: Object.entries(rows).map(([key, value_json]) => ({ key, value_json })), affected: 0 }) },
  now: () => 1,
}).localAccess();

test('a missing or unreadable guard keeps the saved access mode', async () => {
  assert.equal(await accessFor({ localAccess: '"locked"' }), 'locked');
  assert.equal(await accessFor({ localAccess: '"locked"', 'localAccess.guard': '"sideways"' }), 'locked');
  assert.equal(await accessFor({ localAccess: '"open"', 'localAccess.guard': '"locked"' }), 'locked');
  assert.equal(await accessFor({}), 'open');
});
