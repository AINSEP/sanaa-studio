import assert from 'node:assert/strict';
import test from 'node:test';
import { createEditorClaims, createReporter } from '../src/editor-frame/claims.js';
import { invokeInEditor } from '../src/editor-frame/hooks.js';

/** Studio's server: one connection per editor, the newest winning, as two browser tabs see it. */
function studio() {
  const newest = new Map<string, string>();
  function tab(name: string, moduleId: string) {
    const claims = createEditorClaims({ waitMs: 50 });
    let token: string | undefined;
    const reporter = createReporter({ bindToken: () => token, send: async bound => { newest.set(moduleId, bound); } });
    return {
      claims,
      mount: () => claims.mount(moduleId, reporter.claim),
      connect: async () => { token = name; reporter.report(); },
    };
  }
  return { newest, tab };
}

/** Records which tab's editor the tool would reach at the moment it is asked for. */
function session(newest: Map<string, string>, moduleId: string) {
  const reached: (string | undefined)[] = [];
  const notices: string[] = [];
  return {
    reached, notices,
    invoke: async () => { reached.push(newest.get(moduleId)); return {}; },
    setNotice: (notice: string) => { notices.push(notice); },
  };
}

const open = { tool: 'document.open', input: {}, unready: 'not ready' };

for (const moduleId of ['photocraft', 'pdfcraft']) {
  test(moduleId + ': a file opens in the tab that asked, though another tab connected first', async () => {
    const server = studio();
    const other = server.tab('B', moduleId);
    other.mount();
    await other.connect();
    const mine = server.tab('A', moduleId);
    const calls = session(server.newest, moduleId);
    // The click opens the editor page, which mounts and connects only afterwards.
    const asked = invokeInEditor(calls, { moduleId, claims: mine.claims }, open);
    mine.mount();
    await mine.connect();
    await asked;
    assert.deepEqual(calls.reached, ['A']);
    // The other tab reconnecting takes the newest place; asking again takes it back.
    await other.claims.claimMounted();
    await invokeInEditor(calls, { moduleId, claims: mine.claims }, open);
    assert.deepEqual(calls.reached, ['A', 'A']);
  });
}

test('a tab whose editor never connects says so and asks for nothing', async () => {
  const server = studio();
  const calls = session(server.newest, 'pdfcraft');
  await invokeInEditor(calls, { moduleId: 'pdfcraft', claims: server.tab('A', 'pdfcraft').claims }, open);
  assert.deepEqual(calls.reached, []);
  assert.deepEqual(calls.notices, ['not ready']);
});
