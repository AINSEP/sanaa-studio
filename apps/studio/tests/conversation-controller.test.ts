import { deferred } from '../../../development/test-support/deferred.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createApi } from '../src/shared/api.js';
import { useConversations } from '../src/shared/chat-conversations.js';
import { runHook } from './run-hook.js';

for (const offline of [false, true]) {
  test('partial deletion replaces the open chat despite a stale refresh, replacement offline: ' + offline, async () => {
    const [a, b, c] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()] as const;
    const rows = [a, b, c].map(id => ({ id, title: null, updatedAt: 1, messageCount: 0 }));
    const stale = deferred<Response>();
    let reads = 0;
    const success = (value: unknown) => Response.json({ ok: true, value });
    const api = createApi(async (_, request) => {
      const { id, input } = JSON.parse(String(request?.body));
      if (id === 'chat.conversation.list') {
        reads++;
        if (reads === 2) return stale.promise;
        return success(reads === 1 ? rows : rows.slice(1));
      }
      if (id === 'chat.history') {
        if (offline && input.conversationId === b) throw new Error('offline');
        return success([]);
      }
      if (input.id === a) return success({ deleted: true });
      return Response.json({ ok: false, code: 'busy', message: 'Busy' });
    });
    const hook = runHook(() => useConversations({ api, enabled: true }));
    try {
      await hook.settle();
      assert.equal(hook.current.active?.id, a);
      const refresh = hook.current.refreshList();
      const result = await hook.current.remove([a, b, c]);
      stale.resolve(success(rows));
      await refresh;
      await hook.settle();
      assert.deepEqual(hook.current.rows, rows.slice(1));
      assert.equal(hook.current.active?.id, offline ? undefined : b);
      assert.equal(hook.current.failure, offline ? 'offline' : 'Busy (busy)');
      assert.deepEqual(result.deleted, [a]);
      assert.deepEqual(result.failed, [b]);
      assert.deepEqual(result.kept, [c]);
    } finally { hook.unmount(); await hook.settle(); }
  });
}
