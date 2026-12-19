import assert from 'node:assert/strict';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { ModelUnavailable } from '../src/errors.js';
import { pickModel, pinnedModel } from '../src/native.js';
import { models } from '../src/profile.js';

const rows = [
  { id: 'claude-fable-5-2', identityKind: 'concrete' },
  { id: 'sonnet', identityKind: 'alias' },
  { id: 'claude-sonnet-5-5', identityKind: 'concrete' },
];

test('an alias pin the CLI lists is launched as is, not swapped for the first concrete model', () => {
  assert.equal(pickModel('sonnet', rows), 'sonnet');
});

test('a concrete pin the CLI lists is launched as is', () => {
  assert.equal(pickModel('claude-sonnet-5-5', rows), 'claude-sonnet-5-5');
});

test('an unlisted pin falls back to the first concrete model, and an empty list keeps the pin', () => {
  assert.equal(pickModel('gpt-retired', rows), 'claude-fable-5-2');
  assert.equal(pickModel('sonnet', []), 'sonnet');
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
