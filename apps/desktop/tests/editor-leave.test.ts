import assert from 'node:assert/strict';
import test from 'node:test';
import { editorLeave, type LeaveChoice } from '../src/editor-leave.js';
import { isStudioReply } from '../src/leave-window.js';

test('a clean editor closes without asking or saving', async () => {
  const calls: string[] = [];
  const leave = editorLeave({
    inspect: async () => [], choose: async () => { calls.push('ask'); return 'cancel'; },
    save: async () => { calls.push('save'); return true; }, saveFailed: async () => { calls.push('failed'); },
    leave: intent => { calls.push(intent); },
  });
  await leave('close');
  assert.deepEqual(calls, ['close']);
});

test('overlapping close and quit requests share the same decision and wait for the save', async () => {
  const calls: string[] = [];
  let answer!: (choice: LeaveChoice) => void;
  const choice = new Promise<LeaveChoice>(resolve => { answer = resolve; });
  const leave = editorLeave({
    inspect: async () => ['PhotoCraft — Poster.psd'],
    choose: async (_intent, names) => { calls.push(...names ?? []); return choice; },
    save: async () => { calls.push('save'); return true; },
    saveFailed: async () => { calls.push('failed'); },
    leave: intent => { calls.push(intent); },
  });
  const closing = leave('close');
  assert.equal(leave('close'), closing);
  await Promise.resolve();
  assert.deepEqual(calls, ['PhotoCraft — Poster.psd']);
  answer('save');
  await closing;
  assert.deepEqual(calls, ['PhotoCraft — Poster.psd', 'save', 'close']);
});

test('a failed save keeps the window open and lets the owner retry or discard', async () => {
  const calls: string[] = [];
  const answers: LeaveChoice[] = ['save', 'cancel', 'discard'];
  const leave = editorLeave({
    inspect: async () => ['Poster.psd'], choose: async () => answers.shift()!,
    save: async () => false, saveFailed: async () => { calls.push('failed'); },
    leave: intent => { calls.push(intent); },
  });
  await leave('close');
  await leave('close');
  assert.deepEqual(calls, ['failed']);
  await leave('close');
  assert.deepEqual(calls, ['failed', 'close']);
});

test('an unavailable renderer still offers a way to close the window', async () => {
  const calls: string[] = [];
  const leave = editorLeave({
    inspect: async () => undefined, choose: async (_intent, items) => { assert.equal(items, undefined); return 'discard'; },
    save: async () => false, saveFailed: async () => undefined, leave: intent => { calls.push(intent); },
  });
  await leave('close');
  assert.deepEqual(calls, ['close']);
});

test('reload waits for permission even when the page cannot name the unsaved work', async () => {
  const calls: string[] = [];
  const leave = editorLeave({
    inspect: async () => [], choose: async intent => { calls.push('ask:' + intent); return 'discard'; },
    save: async () => false, saveFailed: async () => undefined, leave: intent => { calls.push(intent); },
  });
  await leave('reload');
  assert.deepEqual(calls, ['ask:reload', 'reload']);
});

test('close replies come only from the Studio top frame of the window being closed', () => {
  const mainFrame = { url: 'sanaa://studio/library' };
  const contents = { mainFrame } as Parameters<typeof isStudioReply>[1];
  const accepts = (sender: object, senderFrame: object | null) =>
    isStudioReply({ sender, senderFrame } as Parameters<typeof isStudioReply>[0], contents);
  assert.equal(accepts(contents, mainFrame), true);
  assert.equal(accepts({}, mainFrame), false);
  assert.equal(accepts(contents, { url: 'sanaa://studio/library' }), false);
  assert.equal(accepts(contents, null), false);
  mainFrame.url = 'https://studio/library';
  assert.equal(accepts(contents, mainFrame), false);
});

test('a restart to update waits until the editor can confirm all work is saved', async () => {
  const calls: string[] = [];
  let items: readonly string[] | undefined = ['Poster.psd'];
  const leave = editorLeave({
    inspect: async () => items, choose: async intent => { calls.push('show:' + intent); return 'discard'; },
    save: async () => true, saveFailed: async () => undefined, leave: intent => { calls.push(intent); },
  });
  await leave('update');
  items = undefined;
  await leave('update');
  assert.deepEqual(calls, ['show:update', 'show:update']);
  items = [];
  await leave('update');
  assert.deepEqual(calls, ['show:update', 'show:update', 'update']);
});
