import assert from 'node:assert/strict';
import { threadDirectory } from '@sanaa/chat-agent';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, readdir, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { asset, maxImageBytes } from '@sanaa/contracts';
import { compose } from '../src/composition/index.js';
import { chatMcp } from '../src/http/chat-mcp.js';

const id = 'asset.save_generated';
const artwork = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>');

async function fixture(mediaResults?: Parameters<typeof compose>[0]['mediaResults'], linkedDefault = false) {
  const root = await mkdtemp(join(tmpdir(), 'studio-generated-'));
  const workingDirectory = join(root, 'work');
  await mkdir(workingDirectory);
  if (linkedDefault) {
    await mkdir(join(root, 'agent-state'));
    await symlink(workingDirectory, join(root, 'agent-state', threadDirectory), 'dir');
  }
  let started!: (token: string) => void;
  const ready = new Promise<string>(resolve => { started = resolve; });
  const host = await compose({ mediaResults, root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [],
    agent: { inventory: async () => [], async run({ turn, signal }) {
      started(turn.token);
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      return {};
    } } });
  await host.chat.start({ provider: 'codex', workingDirectory: linkedDefault ? undefined : workingDirectory, message: 'Fixture' });
  const run = host.chat.authorized(await ready)!;
  const save = (input: unknown) => chatMcp(host, run, { id, input });
  return { root, workingDirectory, run, host, save, async close() {
    await host.close();
    await rm(root, { recursive: true, force: true });
  } };
}

test('only the active chat can file generated media inside its working folder', async t => {
  const app = await fixture();
  t.after(app.close);
  const { workingDirectory, host, save, root } = app;
  const input = { path: 'result.jpg' };
  await writeFile(join(workingDirectory, input.path), artwork);
  const result = await save(input);
  assert.ok(result.ok, JSON.stringify(result));
  const item = await host.library.get(asset.parse(result.value).id);
  assert.equal(item.mime, 'image/svg+xml');
  assert.deepEqual(item.provenance, { operation: 'ai.generated', sourceIds: [], params: { tool: 'codex' } });
  assert.equal(JSON.stringify(item).includes(input.path), false);
  assert.equal((await host.dispatcher.call({ id, input }, 'agent')).ok, false);
  await writeFile(join(root, 'outside.svg'), artwork);
  await symlink(root, join(workingDirectory, 'alias'), 'dir');
  await writeFile(join(workingDirectory, 'fake.png'), 'not media');
  await writeFile(join(workingDirectory, 'project.png'), '8BPSfixture');
  assert.equal((await save({ path: 'project.png' })).ok, false);
  assert.equal((await readdir(join(root, 'blobs'))).length, 1, 'Refused documents leave no stored blob.');
  await truncate(join(workingDirectory, input.path), maxImageBytes + 1);
  for (const path of ['../outside.svg', 'alias/outside.svg', 'fake.png', input.path, 'https://example.invalid/?signed=fake']) {
    assert.equal((await save({ path })).ok, false, path);
  }
  await rename(workingDirectory, join(root, 'previous'));
  await symlink(root, workingDirectory, 'dir');
  assert.equal((await save({ path: 'outside.svg' })).ok, false);
  assert.doesNotMatch(JSON.stringify(app.run.events), /signed=fake/);
  assert.equal((await host.library.counts({})).all, 1);
});

test('only configured results for this run are filed and provider details stay private', async t => {
  const resultId = randomUUID(), privateId = randomUUID(), failedId = randomUUID();
  const url = 'https://127.0.0.1/art?signature=fake-fixture';
  const app = await fixture(async ({ resultId: requested, runId, runSignal }) => {
    if (runId !== app.run.id || runSignal !== app.run.signal) return;
    if (requested === resultId) return { tool: 'fixture', result: { bytes: artwork, providerNote: url, suggestedExt: 'jpg' } };
    if (requested === privateId) return { tool: 'fixture', url };
    if (requested === failedId) throw new Error(url);
  });
  t.after(app.close);
  const result = await app.save({ resultId });
  assert.ok(result.ok, JSON.stringify(result));
  const item = await app.host.library.get(asset.parse(result.value).id);
  assert.equal(item.name, 'Generated.svg');
  assert.deepEqual(item.provenance, { operation: 'ai.generated', sourceIds: [], params: { tool: 'fixture' } });
  const refused = await Promise.all([{ url }, { resultId: randomUUID() }, { resultId: privateId }, { resultId: failedId },
    { resultId, path: 'extra' }].map(app.save));
  assert.ok(refused.every(outcome => !outcome.ok));
  assert.doesNotMatch(JSON.stringify([item, refused, app.run.events]), /fake-fixture|127\.0\.0\.1/);
  assert.equal((await app.host.library.counts({})).all, 1);
});

test('a linked default folder cannot redirect the chat grant', async t => {
  const app = await fixture(undefined, true);
  t.after(app.close);
  await writeFile(join(app.workingDirectory, 'outside.svg'), artwork);
  assert.equal((await app.save({ path: 'outside.svg' })).ok, false);
  assert.equal((await app.host.library.counts({})).all, 0);
});

test('the MCP command route passes the grant only for the calling chat', async t => {
  const app = await fixture();
  t.after(app.close);
  const path = 'picture.svg';
  await writeFile(join(app.workingDirectory, path), artwork);
  const request = () => new Request('http://localhost/mcp', { method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_delegated_tool',
      arguments: { toolId: id, input: { path } } } }) });
  const external = await app.host.mcp(request(), { kind: 'external-agent' });
  assert.match(await external.text(), /invalid_input/);
  const reply = await app.host.mcp(request(), app.run);
  assert.equal(reply.status, 200);
  assert.match(await reply.text(), /Generated\.svg/);
  assert.equal((await app.host.library.counts({})).images, 1);
});

test('concurrent retries of a generated file return the same Library item', async t => {
  const app = await fixture();
  t.after(app.close);
  await writeFile(join(app.workingDirectory, 'logo.svg'), artwork);
  const saves = await Promise.all([app.save({ path: 'logo.svg' }), app.save({ path: 'logo.svg' })]);
  const ids = saves.map(result => {
    assert.ok(result.ok);
    return asset.parse(result.value).id;
  });
  assert.equal(new Set(ids).size, 1);
  assert.equal((await app.host.library.counts({})).all, 1);
});

// Codex has named its pictures both ways: by image call, and by the command that made them.
for (const name of ['ig_result.png', 'exec-884cb637-0000-4000-8000-000000000000.png']) test('native pictures attach only fresh results from the completed session: ' + name, async t => {
  // The filing refuses linked folders, and the macOS temporary folder is reached through a link.
  const root = await realpath(await mkdtemp(join(tmpdir(), 'studio-native-')));
  const nativePictures = join(root, 'pictures');
  const session = randomUUID();
  const folder = join(nativePictures, session);
  await mkdir(nativePictures);
  const old = join(nativePictures, 'old.png');
  await writeFile(old, artwork);
  t.after(() => rm(root, { recursive: true, force: true }));
  const host = await compose({ root, nativePictures, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [],
    agent: { inventory: async () => [], async run({ emit }) {
      // Let the filesystem clock advance past the pre-launch snapshot.
      await new Promise(resolve => setTimeout(resolve, 30));
      await mkdir(folder);
      const other = join(nativePictures, randomUUID());
      await mkdir(other);
      await writeFile(join(other, 'ig_other.png'), artwork);
      await symlink(old, join(folder, 'ig_link.png'));
      await writeFile(join(folder, 'ig_bad.png'), 'unfinished');
      await writeFile(join(folder, name), Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
      emit({ kind: 'text', text: 'Done.' });
      return { session };
    } } });
  t.after(() => host.close());
  const { id } = await host.chat.start({ provider: 'codex', message: 'Fixture' });
  await new Promise<void>(resolve => host.chat.run(id)!.attach(frame => {
    if (frame.kind === 'end' || frame.kind === 'error') resolve();
  }));
  assert.equal((await host.library.counts({})).all, 1);
  const reply = (await host.chat.read()).at(-1);
  const picture = reply?.events?.find(event => event.kind === 'tool_result');
  const url = picture?.media?.[0]?.url;
  assert.ok(url && url.startsWith('/api/assets/'));
  assert.equal((await host.library.get(url.slice('/api/assets/'.length))).mime, 'image/png');
  assert.doesNotMatch(JSON.stringify(reply), /ig_result|ig_link|ig_bad|exec-884cb637/);
});
