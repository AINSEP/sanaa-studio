import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import test from 'node:test';
import { createNoopObservabilityPort } from '@jini-ai/core/contracts/observability';
import { ProgramFailure } from '../src/adapters/process.js';
import { createErrors } from '../src/errors.js';

test('the failure record of an engine run keeps a clean tail of its stderr', () => {
  const messages: string[] = [];
  const observability = { ...createNoopObservabilityPort({}),
    reportError: ({ error }: { error: unknown }) => { messages.push((error as Error).message); return true; } };
  const key = 'sk-ant-api03-' + 'a1B2c3D4'.repeat(6);
  const stderr = 'dropped '.repeat(1000) + '\n' + homedir() + '/clip.mov and /home/someone/x\nkey ' + key + '\nlast words';
  const failure = new ProgramFailure('engine exited with code 1', stderr);
  createErrors({ observability }).reporter.record({ error: failure, operation: 'test.engine', step: 'Run engine' });
  const [message = ''] = messages;
  assert.match(message, /^engine exited with code 1\nEngine stderr:\n/);
  assert.match(message, /~\/clip\.mov and ~\/x/);
  assert.ok(message.endsWith('last words'));
  assert.ok(!message.includes(key) && !message.includes(homedir()) && message.length < 4200);
});
