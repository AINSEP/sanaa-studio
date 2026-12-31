import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { localTracePath, openTrace } from '@sanaa/trace-sqlite';
import { fixture, nativeTurn, subprocessFixture } from './fixtures/chat-host.js';
import { environment } from './fixtures/external-driver.js';

test('an unavailable CLI has a reference and another provider still works', async context => {
  environment(context, { JINI_EXTERNAL_DRIVER: undefined });
  const app = await subprocessFixture('codex');
  context.after(() => app.close());
  const reply = await app.post('/api/chat', { provider: 'external-driver', message: 'Hello' }, AbortSignal.timeout(12_000));
  const wire = await reply.text();
  assert.match(wire, /Install it/);
  assert.match(wire, /"errorId":"ERR-/);
  assert.match(await nativeTurn(app), /event: end/);
});

for (const [label, script] of [['exits', 'process.exit(7)'], ['prints junk', 'console.log("junk"); process.exit(0)']] as const) {
  test('when the CLI ' + label + ' during startup, give a next step and let the owner retry', async context => {
    const app = await subprocessFixture('claude', { traced: true });
    context.after(() => app.close());
    const cli = join(app.bin, 'claude.mjs');
    const original = await readFile(cli);
    await writeFile(cli, script);
    const wire = await nativeTurn(app, 'claude');
    await writeFile(cli, original);
    assert.match(await nativeTurn(app, 'claude'), /event: end/);
    assert.match(wire, /"errorId":"ERR-/);
    assert.match(wire, /try again/i);
    await app.provider.stop();
    const db = new DatabaseSync(app.tracePath, { readOnly: true });
    try {
      const rows = db.prepare('SELECT operation, error_id, trace_id FROM errors').all();
      assert.equal(rows.length, 1, JSON.stringify(rows));
      assert.equal(rows[0]?.error_id, /ERR-[A-F0-9-]+/.exec(wire)?.[0]);
      assert.ok(rows[0]?.trace_id);
    } finally { db.close(); }
  });
}

test('slow and refused HTTP providers end the stream once and a later turn works', async context => {
  const root = await mkdtemp(join(tmpdir(), 'studio-provider-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  let respond = false;
  const server = createServer((_req, res) => { if (respond) res.end('Recovered'); });
  context.after(() => { server.closeAllConnections(); server.close(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const path = localTracePath(root);
  const trace = await openTrace({ settings: { path, scenario: 'fixture', commit: 'fixture', local: true } });
  assert.ok(trace?.local);
  context.after(() => trace.close());
  const app = await fixture({ root, trace, provider: {
    inventory: async () => [{ id: 'claude', installed: true, auth: 'signed-in' }],
    async run({ emit }) {
      const response = await fetch('http://127.0.0.1:' + address.port, { signal: AbortSignal.timeout(500) });
      emit({ kind: 'text', text: await response.text() });
      return {};
    },
  } });
  context.after(() => app.close());
  const turn = async () => (await app.post('/api/chat', { provider: 'claude', message: 'Hello' }, AbortSignal.timeout(5000))).text();
  const slow = await turn();
  server.closeAllConnections();
  server.close();
  await once(server, 'close');
  const refused = await turn();
  respond = true;
  server.listen(address.port, '127.0.0.1');
  await once(server, 'listening');
  // Join the pieces: a last letter that could start the run's secret token arrives in a piece of its own.
  const later = [...(await turn()).matchAll(/^data: (\{"delta".*)$/gm)].map(line => JSON.parse(line[1]!).delta).join('');
  assert.equal(later, 'Recovered');
  for (const wire of [slow, refused]) {
    assert.equal(wire.match(/event: error/g)?.length, 1);
    assert.match(wire, /"errorId":"ERR-/);
    assert.match(wire, /try again/i);
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db.prepare("SELECT message, trace_id FROM errors WHERE operation = 'chat.run'").all();
    assert.equal(rows.length, 2);
    assert.ok(rows.every(row => row.trace_id));
    assert.match(slow, /timed out/i);
    assert.match(refused, /refused/i);
    assert.match(JSON.stringify(rows), /timeout|timed out/i);
    assert.match(JSON.stringify(rows), /refused/i);
  } finally { db.close(); }
});
