import assert from 'node:assert/strict';
import test from 'node:test';
import { pickModel } from '../src/native.js';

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
