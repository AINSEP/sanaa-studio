import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { externalDriverTools } from '@sanaa/chat-agent';
import sharp from 'sharp';
import { chatCall, nativeTurn, subprocessFixture } from './fixtures/chat-host.js';
import { chatStream, driverCli, optedIn } from './fixtures/external-driver.js';

async function start(context: TestContext) {
  const directory = await optedIn(context);
  const app = await subprocessFixture('codex');
  context.after(() => app.close());
  const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#123456' } }).png().toBuffer();
  const { uploadId } = await app.host.files.stage(png);
  await chatCall(app, 'asset.import', { id: uploadId, uploadId, name: 'Driver fixture', folderId: null });
  const runId = randomUUID();
  const chat = chatStream(await app.post('/api/chat', { provider: 'external-driver', message: 'Tidy the Library', runId }, AbortSignal.timeout(60_000)));
  return { app, chat, assetId: uploadId, runId, driver: await driverCli({ directory, runId }) };
}

function trashed(app: Awaited<ReturnType<typeof start>>['app']) {
  return chatCall(app, 'library.trash.list', {}).then(value => JSON.stringify(value));
}

test('an outside process plays a whole turn through jini-driver', { timeout: 90_000 }, async context => {
  const { app, chat, assetId, runId, driver } = await start(context);
  const first = await driver.next();
  assert.equal(first.runId, runId);
  assert.deepEqual(first.tools.map(tool => tool.id), [...externalDriverTools]);
  assert.match(JSON.stringify(first.messages), /Sanaa Studio creative assistant[\s\S]*Tidy the Library/);

  await driver.tool(first, 'describe_tool', { id: 'asset.get' });
  const described = await driver.result(first);
  assert.match(JSON.stringify(described.results), /inputSchema[\s\S]*execute_readonly_delegated_tool/);
  await driver.tool(described, 'search_tools', { query: 'read one Library asset', limit: 5 });
  const found = await driver.result(described);
  assert.match(JSON.stringify(found.results), /asset\./);

  await driver.tool(found, 'execute_readonly_delegated_tool', { toolId: 'asset.get', input: { id: assetId } });
  const read = await driver.result(found);
  assert.match(JSON.stringify(read.results[0]?.content), /Driver fixture/);
  await chat.until(/"kind":"tool_use","name":"asset\.get"/);
  await chat.until(/"kind":"tool_result"[^\n]*Driver fixture/);

  await driver.tool(read, 'no_such_tool', {});
  const unknown = await driver.result(read);
  assert.match(JSON.stringify(unknown.results[0]?.content), /"isError":true/);
  assert.match(JSON.stringify(unknown.results[0]?.content), /no_such_tool/);

  await driver.reply(unknown, 'The fixture asset is in the Library.');
  const wire = await chat.ended;
  assert.match(wire, /The fixture asset is in the Library\./);
  assert.match(wire, /event: end\ndata: \{"status":"succeeded"\}/);
  for (const name of ['describe_tool', 'search_tools']) assert.ok(wire.includes('"name":"' + name + '"'), name);
  assert.match(await nativeTurn(app), /event: end\ndata: \{"status":"succeeded"\}/, 'A real CLI still works in the same worker.');
});

for (const approve of [true, false]) {
  test('a driver tool call waits for the owner, who ' + (approve ? 'approves' : 'declines'), { timeout: 90_000 }, async context => {
    const { app, chat, assetId, driver } = await start(context);
    const first = await driver.next();
    await driver.tool(first, 'execute_delegated_tool', { toolId: 'asset.trash', input: { id: assetId } });
    const card = await chat.until(/"name":"studio_approval","id":"([^"]+)"/);
    assert.ok(!(await trashed(app)).includes(assetId), 'Nothing runs before the answer.');
    await chatCall(app, 'chat.approval.respond', { id: card[1], approve });
    const after = await driver.result(first);
    const content = JSON.stringify(after.results[0]?.content);
    if (approve) assert.doesNotMatch(content, /"isError":true/);
    else assert.match(content, /declined[\s\S]*"isError":true|"isError":true[\s\S]*declined/);
    assert.equal((await trashed(app)).includes(assetId), approve);
    await driver.reply(after, 'Done.');
    assert.match(await chat.ended, /event: end\ndata: \{"status":"succeeded"\}/);
  });
}
