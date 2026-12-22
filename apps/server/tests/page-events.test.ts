import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createNoopObservabilityPort, type ErrorReport } from '@jini-ai/core/contracts/observability';
import { pageEventsPath } from '@sanaa/contracts';
import { pageEventsHandler } from '../src/adapters/jini/page-events.js';

test('an error the page reports reaches the server trace port', async context => {
  const reports: ErrorReport[] = [];
  const observability = { ...createNoopObservabilityPort({}), reportError: (report: ErrorReport) => { reports.push(report); return true; } };
  const server = createServer(pageEventsHandler({ observability, sameOrigin: () => true }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => server.close());
  const response = await fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + pageEventsPath, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify([{ type: 'error', error: { message: 'page broke' }, context: { operation: 'ui.page', attributes: {} } }]),
  });
  assert.equal(response.status, 200);
  assert.equal(reports[0]?.error instanceof Error && reports[0].error.message, 'page broke');
});
