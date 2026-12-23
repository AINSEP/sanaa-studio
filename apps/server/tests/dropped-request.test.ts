import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoopObservabilityPort } from '@jini-ai/core/contracts/observability';
import { defineTool, empty } from '@sanaa/contracts';
import { createApprovals } from '../src/approvals.js';
import { createErrors } from '../src/errors.js';
import { createDispatcher } from '../src/tool-operations.js';

/** A write tool that waits for its caller to leave, then throws what `thrown` makes of the abort. */
async function leave(thrown: (signal: AbortSignal) => unknown) {
  const left = new AbortController();
  const tool = defineTool({ id: 'test.slow', risk: 'write', description: 'Slow test work.', input: empty, example: {},
    run: (_input, context) => { left.abort(); throw thrown(context.signal!); } });
  const incidents: unknown[] = [];
  const states: string[] = [];
  const observability = { ...createNoopObservabilityPort({}), reportError: ({ error }: { error: unknown }) => { incidents.push(error); return true; } };
  const dispatcher = createDispatcher({ approvals: createApprovals(() => 10), errors: createErrors({ observability }),
    registry: new Map([[tool.id, tool]]), async audit({ state }) { states.push(state); } });
  const result = await dispatcher.call({ id: tool.id, input: {} }, 'owner', { signal: left.signal });
  return { code: result.ok ? undefined : result.code, incidents: incidents.length, states };
}

test('a request its caller dropped is recorded as cancelled, not as an error', async () => {
  const cancelled = { code: 'unavailable', incidents: 0, states: ['cancelled'] };
  assert.deepEqual(await leave(signal => signal.reason), cancelled);
  assert.deepEqual(await leave(signal => Object.assign(new Error('Stopped.', { cause: signal.reason }), { name: 'AbortError' })), cancelled);
});

test('another failure that follows the abort is still recorded', async () => {
  assert.deepEqual(await leave(() => new Error('The disk is full.')), { code: 'incident', incidents: 1, states: ['failed'] });
});
