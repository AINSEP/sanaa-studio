import assert from 'node:assert/strict';
import test from 'node:test';
import { actionName, activityTime } from '../src/shared/action-names.js';

test('activity rows name the action and say which day it happened', () => {
  const t = (key: string) => key;
  assert.equal(actionName('canvas.document.create', t), 'Create canvas document');
  assert.equal(actionName('brand.set_active', t), 'Set active brand');
  assert.equal(actionName('chat.send', t), 'Send chat message');
  const morning = Date.UTC(2026, 0, 5, 12);
  assert.notEqual(activityTime(morning), activityTime(morning + 86_400_000));
});
