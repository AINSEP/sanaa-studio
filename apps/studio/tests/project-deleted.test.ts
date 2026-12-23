import assert from 'node:assert/strict';
import test from 'node:test';
import { projectGone } from '../src/pages/project-model.js';

const failed = { error: new Error('Project not found.') };

test('an open project leaves the page once it is neither listed nor readable', () => {
  assert.equal(projectGone('a', { value: [{ id: 'b' }] }, failed), true);
  assert.equal(projectGone('a', { value: [] }, failed), true);
});

test('a project stays open while either read still has it, or the list could not be read', () => {
  assert.equal(projectGone('a', { value: [{ id: 'a' }] }, failed), false);
  assert.equal(projectGone('a', { value: [{ id: 'b' }] }, {}), false);
  assert.equal(projectGone('a', { value: [{ id: 'b' }], error: new Error('offline') }, failed), false);
  assert.equal(projectGone('a', {}, failed), false);
  assert.equal(projectGone(undefined, { value: [] }, failed), false);
});
