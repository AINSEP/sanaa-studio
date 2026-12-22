import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { ChatProvider } from '@sanaa/chat';
import { deferred } from '../../../development/test-support/deferred.js';
import { chatCall, fixture } from './fixtures/chat-host.js';

/** A chat run held open, so its token is live while the test calls the routes. */
async function heldRun(context: TestContext, provider: 'claude' | 'external-driver') {
  const root = await mkdtemp(resolve('.cache/chat-routes-'));
  const token = deferred<string>();
  const finish = deferred<void>();
  const app = await fixture({ root, provider: {
    inventory: async () => [],
    async run({ turn, emit }) {
      token.resolve(turn.token);
      await finish.promise;
      emit({ kind: 'text', text: 'Done.' });
      return {};
    },
  } satisfies ChatProvider });
  context.after(async () => { finish.resolve(); await app.close(); await rm(root, { recursive: true, force: true }); });
  const runId = randomUUID();
  await chatCall(app, 'chat.send', { runId, provider, message: 'Hold the run' });
  return { app, runId, token: await token.promise };
}

type Held = Awaited<ReturnType<typeof heldRun>>;
function requests({ app, runId }: Held, headers: Record<string, string>) {
  const post = (body: unknown, type = 'application/json') => fetch(app.address + '/api/delegated-tool-calls', {
    method: 'POST', headers: { 'content-type': type, ...headers }, body: JSON.stringify(body) });
  const call = { runId, toolUseId: randomUUID(), toolId: 'execute_delegated_tool', input: { toolId: 'studio.ids.new', input: { count: 1 } } };
  return {
    describe: () => fetch(app.address + '/api/tools/asset.get', { headers }),
    search: () => fetch(app.address + '/api/tools/search?q=library&limit=3', { headers }),
    delegate: () => post(call), post, call,
  };
}

async function refused(held: Held, headers: Record<string, string>) {
  const routes = requests(held, headers);
  for (const response of [await routes.describe(), await routes.search(), await routes.delegate()]) {
    assert.equal(response.status, 403);
    assert.match(await response.text(), /Local access is locked/);
  }
}

test('the driver routes stay locked without a run token', async context => {
  const held = await heldRun(context, 'external-driver');
  await refused(held, {});
  await refused(held, { authorization: 'Bearer ' + 'a'.repeat(64) });
});

test('a CLI run token cannot use the driver routes', async context => {
  const held = await heldRun(context, 'claude');
  await refused(held, { authorization: 'Bearer ' + held.token });
});

test('a driver run token reaches only its own run, and stops with it', async context => {
  const held = await heldRun(context, 'external-driver');
  const routes = requests(held, { authorization: 'Bearer ' + held.token });
  for (const response of [await routes.describe(), await routes.search(), await routes.delegate()]) {
    assert.equal(response.status, 200);
    assert.doesNotMatch(await response.text(), /"isError":true/);
  }
  assert.equal((await routes.post({ ...routes.call, runId: randomUUID() })).status, 403);
  assert.equal((await routes.post(routes.call, 'text/plain')).status, 415);
  assert.equal((await routes.post({ runId: held.runId })).status, 400);
  await chatCall(held.app, 'chat.stop', { id: held.runId });
  await refused(held, { authorization: 'Bearer ' + held.token });
});
