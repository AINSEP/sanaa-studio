import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { subprocessFixture } from './fixtures/chat-host.js';

test('closing Studio stops a native CLI with a reply in progress', { timeout: 35_000 }, async () => {
  const app = await subprocessFixture('claude', { personal: false, fullAccess: false });
  let pid: number;
  try {
    const reply = await app.post('/api/chat', { provider: 'claude', message: 'wait for fixture stop' }, AbortSignal.timeout(15_000));
    assert.equal(reply.status, 200);
    pid = await readPid(reply);
    assert.equal(process.kill(pid, 0), true);
  } finally {
    await app.close();
  }
  for (let attempt = 0; attempt < 30 && alive(pid); attempt++) await delay(100);
  assert.equal(alive(pid), false);
});

async function readPid(reply: Response) {
  const reader = reply.body!.getReader();
  const decoder = new TextDecoder();
  let wire = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      assert.equal(done, false, wire);
      wire += decoder.decode(value, { stream: true });
      const match = /Waiting in fixture process (\d+)(?=\\|")/.exec(wire);
      if (match) return Number(match[1]);
    }
  } finally {
    reader.releaseLock();
  }
}

function alive(pid: number) {
  try { return process.kill(pid, 0); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}
