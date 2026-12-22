import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createEditorClaims, createReporter, frameEditor, editorWaitMs } from '../src/editor-frame/claims.js';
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
      mount: (usable: Promise<boolean> = Promise.resolve(true)) => claims.mount(moduleId, frameEditor(reporter, usable)),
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

/** Start a claim on a fake clock and report how it stands. */
function claiming(claims: ReturnType<typeof createEditorClaims>) {
  const state: { claimed?: boolean } = {};
  void claims.claim('pdfcraft').then(claimed => { state.claimed = claimed; });
  return state;
}

/** Let settled promises run; the fake clock holds only timers. */
const flush = () => new Promise<void>(resolve => { setImmediate(resolve); });

function slowTab(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const claims = createEditorClaims({ waitMs: editorWaitMs });
  let token: string | undefined;
  const reporter = createReporter({ bindToken: () => token, send: async () => undefined });
  let load!: (ready: boolean) => void;
  const usable = new Promise<boolean>(resolve => { load = resolve; });
  return {
    claims, load, mount: () => claims.mount('pdfcraft', frameEditor(reporter, usable)),
    connect: () => { token = 'A'; reporter.report(); },
    later: async (ms: number) => { t.mock.timers.tick(ms); await flush(); },
  };
}

test('an open waits for an editor that is still being checked or loading', async t => {
  const page = slowTab(t);
  const state = claiming(page.claims);
  await page.later(30_000);
  page.mount();
  page.connect();
  await page.later(60_000);
  assert.equal(state.claimed, undefined);
  page.load(true);
  await flush();
  assert.equal(state.claimed, true);
});

test('an open gives up at once when the editor fails to load, its page goes away or it is not installed', async t => {
  const page = slowTab(t);
  page.mount();
  const failed = claiming(page.claims);
  page.load(false);
  await flush();
  assert.equal(failed.claimed, false);
  const waitingOn = createEditorClaims({ waitMs: editorWaitMs });
  const absent = claiming(waitingOn);
  waitingOn.absent('pdfcraft');
  await flush();
  assert.equal(absent.claimed, false);
});

test('an open gives up after two minutes of loading', async t => {
  const page = slowTab(t);
  page.mount();
  const state = claiming(page.claims);
  await page.later(119_999);
  assert.equal(state.claimed, undefined);
  await page.later(1);
  assert.equal(state.claimed, false);
});

test('a chat message is not held up by an editor that has not connected', async t => {
  const page = slowTab(t);
  page.mount();
  let sent = false;
  void page.claims.claimMounted().then(() => { sent = true; });
  await flush();
  assert.equal(sent, true);
});
