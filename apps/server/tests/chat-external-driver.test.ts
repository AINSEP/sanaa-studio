import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { externalDriverTools } from '@sanaa/chat-agent';
import { META_TOOLS, waitTool } from '@jini-ai/mcp';
import { providerStatuses } from '@sanaa/contracts';
import { z } from 'zod';
import { chatCall, nativeTurn, ownerHeaders, subprocessFixture } from './fixtures/chat-host.js';
import { environment, optedIn } from './fixtures/external-driver.js';

async function studio(context: TestContext, options: { electron?: boolean } = {}) {
  const app = await subprocessFixture('codex', options);
  context.after(() => app.close());
  return app;
}

async function providers(app: Awaited<ReturnType<typeof studio>>) {
  const value = z.object({ providers: providerStatuses }).parse(await chatCall(app, 'chat.providers', { refresh: true }));
  return value.providers;
}

async function refusesDriver(app: Awaited<ReturnType<typeof studio>>) {
  assert.ok(!(await providers(app)).some(row => row.id === 'external-driver'));
  const reply = await app.post('/api/chat', { provider: 'external-driver', message: 'Hello' }, AbortSignal.timeout(12_000));
  const wire = await reply.text();
  assert.match(wire, /event: error[\s\S]*This CLI is not installed/);
  assert.match(await nativeTurn(app), /event: end\ndata: \{"status":"succeeded"\}/, 'Other providers keep working.');
}

test('an opted-in, unpackaged Studio lists the external driver last', { timeout: 40_000 }, async context => {
  await optedIn(context);
  const rows = await providers(await studio(context));
  assert.deepEqual(rows.at(-1), { id: 'external-driver', installed: true, auth: 'signed-in' });
  assert.equal(rows.length, 5);
});

test('the external driver cannot be saved as the selected provider', { timeout: 40_000 }, async context => {
  await optedIn(context);
  const app = await studio(context);
  const result = await app.host.dispatcher.call({ id: 'chat.provider.select', input: { provider: 'external-driver' } }, 'owner');
  assert.equal(result.ok, false);
  const settings = await app.host.dispatcher.call({ id: 'chat.conversation.settings.set', input: { provider: 'external-driver' } }, 'owner');
  assert.equal(settings.ok, false);
});

test('the model picker\'s list leaves the external driver out', { timeout: 40_000 }, async context => {
  await optedIn(context);
  const app = await studio(context);
  const reply = await fetch(app.address + '/api/agents', { headers: ownerHeaders });
  const { agents } = z.object({ agents: z.array(z.object({ id: z.string() })) }).parse(await reply.json());
  assert.ok(agents.some(row => row.id === 'codex'));
  assert.ok(!agents.some(row => row.id === 'external-driver'));
});

test('without the variable Studio neither lists nor runs the external driver', { timeout: 40_000 }, async context => {
  environment(context, { JINI_EXTERNAL_DRIVER: undefined });
  await refusesDriver(await studio(context));
});

test('a production Studio ignores the variable', { timeout: 40_000 }, async context => {
  await optedIn(context, { NODE_ENV: 'production' });
  await refusesDriver(await studio(context));
});

test('an Electron Studio ignores the variable', { timeout: 40_000 }, async context => {
  await optedIn(context);
  await refusesDriver(await studio(context, { electron: true }));
});

test('the driver starts with the tools a CLI sees in tools/list', () => {
  assert.deepEqual([...externalDriverTools], [...Object.values(META_TOOLS), waitTool.name]);
});
