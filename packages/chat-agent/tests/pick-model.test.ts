import assert from 'node:assert/strict';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { ModelUnavailable } from '../src/errors.js';
import { unpicked } from '../src/agents.js';
import { requireSubq } from '../src/native.js';
import { sessionScope } from '../src/profile.js';

const resolved = { status: 'resolved', id: 'fixture-model', source: 'config-file',
  resolvedAt: '2026-01-01T00:00:00Z', launchFingerprint: 'fixture' } as const;
const listing = { source: 'live', models: [{ id: 'another', label: 'Another', identityKind: 'concrete' }] } as const;

test('Claude keeps the selection alias and the CLI’s resolved identity', () => {
  const resolution = { ...resolved, selectionId: 'alias' };
  assert.deepEqual(unpicked('claude', { ...listing, models: [...listing.models], defaultModelResolution: resolution }), resolution);
});

test('Codex uses the resolved id when the CLI supplies no selection id', () => {
  assert.deepEqual(unpicked('codex', { source: 'live', models: [], defaultModelResolution: resolved }),
    { ...resolved, selectionId: resolved.id });
});

test('neither the first concrete model nor an empty catalog supplies a missing default', () => {
  assert.equal(unpicked('claude', { ...listing, models: [...listing.models],
    defaultModelResolution: { status: 'unresolved', reason: 'unknown' } }), undefined);
  assert.equal(unpicked('codex', { source: 'fallback', models: [] }), undefined);
});

const subq = [
  { id: 'example/other', label: 'Other', identityKind: 'concrete' },
  { id: 'subq/alias', label: 'Alias', identityKind: 'alias' },
  { id: 'subq/first', label: 'First', identityKind: 'concrete' },
  { id: 'subq/second', label: 'Second', identityKind: 'concrete' },
] as const;

test('OpenCode prefers a listed SubQ default, otherwise the first concrete SubQ row', () => {
  for (const [id, expected] of [['subq/second', 'subq/second'], ['example/other', 'subq/first'], ['subq/missing', 'subq/first']] as const) {
    const found = { source: 'live' as const, models: [...subq], defaultModelResolution: { ...resolved, id } };
    assert.equal(requireSubq(found), expected);
    assert.equal(unpicked('opencode', found)?.id, expected);
  }
});

test('OpenCode refuses missing, alias-only and fallback rows', () => {
  for (const found of [{ source: 'live', models: [] }, { source: 'live', models: subq.slice(0, 2) },
    { source: 'fallback', models: [...subq] }] as const) {
    const catalog = { ...found, models: [...found.models] };
    assert.equal(unpicked('opencode', catalog), undefined);
    assert.throws(() => requireSubq(catalog), (error: unknown) => {
      assert.ok(error instanceof Refusal);
      assert.ok(error instanceof ModelUnavailable);
      assert.equal(error.code, 'unavailable');
      assert.equal(error.traceCode, 'AGENT_MODEL_UNRESOLVED');
      assert.equal(error.message, 'OpenCode cannot launch a SubQ model. Check that the CLI lists a SubQ model.');
      assert.match(error.message, /Check that the CLI lists a SubQ model/);
      return true;
    });
  }
});

test('resume keys retain the original bytes, including null for other providers', () => {
  assert.equal(sessionScope('codex', ['folder']), '["cli-v1","codex","gpt-6.2-sol","folder"]');
  assert.equal(sessionScope('codex', [], 'custom'), '["cli-v1","codex","custom"]');
  for (const id of ['gemini', 'external-driver', 'local'] as const) {
    assert.equal(sessionScope(id, []), JSON.stringify(['cli-v1', id, null]));
  }
});
