import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { asset, maxImageBytes } from '@sanaa/contracts';
import { compose } from '../src/composition/index.js';
import { chatMcp } from '../src/http/chat-mcp.js';

const id = 'asset.save_generated';
const artwork = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>');

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'studio-generated-'));
  const workingDirectory = join(root, 'work');
  await mkdir(workingDirectory);
  let started!: (token: string) => void;
  const ready = new Promise<string>(resolve => { started = resolve; });
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [],
    agent: { inventory: async () => [], async run({ turn, signal }) {
      started(turn.token);
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      return {};
    } } });
  await host.chat.start({ provider: 'codex', workingDirectory, message: 'Fixture' });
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
