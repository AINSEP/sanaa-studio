import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fixtureModule } from '@sanaa/fixture';
import { localTracePath, openLocalTrace } from '@sanaa/trace-sqlite';
import { compose } from '../src/composition/index.js';

test('Studio counts one startup, new installations and accepted sends even when capture fails', async context => {
  const root = await mkdtemp(join(tmpdir(), 'studio-events-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const trace = openLocalTrace({ path: localTracePath(root) });
  assert.ok(trace);
  context.after(() => trace.close());
  const calls: unknown[] = [];
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [fixtureModule],
    trace: { ...trace, productAnalytics: { identify() {}, capture(event) {
      calls.push(event);
      if (event.name === 'chat_turn_sent') return Promise.reject(new Error('offline'));
      throw new Error('offline');
    } } } });
  context.after(() => host.close());
  await host.modules.install('fixture');
  await host.modules.install('fixture');
  await assert.rejects(host.modules.install('missing'));
  const send = (message: string) => host.dispatcher.call({ id: 'chat.send', input: { provider: 'local', message } }, 'owner');
  assert.equal((await send('')).ok, false);
  assert.equal((await send('private text')).ok, true);
  assert.deepEqual(calls, ['app_started', 'module_installed.fixture', 'chat_turn_sent'].map(name => ({ name, userId: 'anonymous' })));
});

test('Studio can start without a usable trace database', async context => {
  const root = await mkdtemp(join(tmpdir(), 'studio-no-trace-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  // A directory cannot be opened as a SQLite file.
  const trace = openLocalTrace({ path: root });
  context.after(async () => { await trace?.close(); });
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, trace, modules: [fixtureModule] });
  context.after(() => host.close());
  const installed = await host.modules.install('fixture');
  assert.equal(installed[0]?.installed, true);
});
