import assert from 'node:assert/strict';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { ModelUnavailable } from '../src/errors.js';
import { unpicked } from '../src/agents.js';
import { pinnedModel } from '../src/native.js';
import { models } from '../src/profile.js';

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

test('opencode launches its pin when listed and refuses instead of falling back', () => {
  assert.equal(pinnedModel('opencode', 'subq/subq-savant-1.4', [{ id: 'subq/subq-savant-1.4', identityKind: 'concrete' }]), 'subq/subq-savant-1.4');
  assert.throws(() => pinnedModel('opencode', 'subq/subq-savant-1.4', []), (error: unknown) => {
    assert.ok(error instanceof Refusal);
    assert.ok(error instanceof ModelUnavailable);
    assert.equal(error.code, 'unavailable');
    assert.equal(error.traceCode, 'AGENT_MODEL_UNRESOLVED');
    assert.ok(error.message.includes(models.opencode), 'The refusal names the opencode pin.');
    assert.match(error.message, /Check that the CLI lists this model/);
    return true;
  });
});
