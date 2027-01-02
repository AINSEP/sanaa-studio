import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createRun } from '../../../features/chat/src/run.js';
import { editorCapability, ok, type ModuleServices } from '@sanaa/contracts';
import { editorSession } from '@sanaa/craft/editor';
import { createLiveEditors } from '../src/adapters/editor-live/live.js';
import { createTransfers } from '../src/adapters/editor-live/transfers.js';
import { chatMcp, type McpOperations } from '../src/http/chat-mcp.js';

/** A page that answers every look with `output` and sends no picture. */
async function lookAt(output: object) {
  const sessions = { routes: [], invoke: async () => ({ output }) };
  const live = createLiveEditors({ sessions, transfers: createTransfers() });
  live.register({ moduleId: 'demo', version: '1.0.0', bindToken: 'token', tab: 'tab' });
  const page = await live.editors.connect({ moduleId: 'demo', version: '1.0.0', signal: new AbortController().signal });
  return page.commands!.look();
}

test('a page that could take no picture hands over its text and the reason', async () => {
  assert.deepEqual(await lookAt({ text: '{"clips":1}', missing: 'no frame was presented' }), { text: '{"clips":1}', missing: 'no frame was presented' });
});

test('a look that names no reason and sends no picture is still an error', async () => {
  await assert.rejects(lookAt({ text: '{"clips":1}' }), /did not send the document/);
});

/** Two Studio tabs with the same editor open. Each answers with its own name and notes what it was asked. */
function twoTabs() {
  const heard: string[] = [];
  const closed = new Set<string>();
  const sessions = { routes: [], invoke: async (token: string, { capabilityId, input }: { capabilityId: string; input: Record<string, unknown> }) => {
    if (closed.has(token)) return undefined;
    heard.push(token + ' ' + capabilityId);
    if (capabilityId !== editorCapability.save) return { output: {} };
    transfers.write(String(input.reply), Buffer.from(token));
    return { output: { name: 'Project' } };
  } };
  const transfers = createTransfers();
  const live = createLiveEditors({ sessions, transfers, connectMs: 1 });
  const register = (tab: string, bindToken = tab) => live.register({ moduleId: 'demo', version: '1.0.0', bindToken, tab });
  const connect = (tab?: string) => live.editors.connect({ moduleId: 'demo', version: '1.0.0', signal: new AbortController().signal, tab });
  return { heard, closed, register, connect, editors: live.editors };
}

test('a call stays with the tab it started in when another tab connects meanwhile', async () => {
  const { heard, register, connect } = twoTabs();
  register('first');
  const page = await connect();
  await page.save();
  register('second');
  await page.saved('Project');
  assert.deepEqual(heard, ['first editor.save', 'first editor.saved']);
  // The same tab connecting again brings a new token.
  register('first', 'first-again');
  await page.saved('Project');
  assert.equal(heard.at(-1), 'first-again editor.saved');
});

test('a call whose tab is gone is refused instead of moving to another tab', async () => {
  const { heard, closed, register, connect } = twoTabs();
  register('first');
  const page = await connect();
  register('second');
  closed.add('first');
  await assert.rejects(page.saved('Project'), /not open/);
  assert.deepEqual(heard, []);
});

test('a reply reaches only the editor in its own tab', async () => {
  const { heard, register, connect } = twoTabs();
  register('first');
  register('second');
  await (await connect('first')).saved('Project');
  assert.deepEqual(heard, ['first editor.saved']);
  await assert.rejects(connect('third'), /not open in the Studio tab/);
});

test('a tool call keeps the tab it was asked in, through the queue and after its caller leaves', async () => {
  const { heard, register, editors } = twoTabs();
  const session = editorSession({ editors, moduleId: 'demo', version: '1.0.0', signal: new AbortController().signal, services: {} as ModuleServices });
  register('first');
  let go!: () => void;
  const busy = session.run({}, () => new Promise<void>(resolve => { go = resolve; }));
  const queued = session.run({}, page => page.saved('Project'));
  const reply = session.run({ tab: 'first' }, async page => { register('second'); await page.save(); await page.saved('Project'); });
  await setImmediate();
  register('second');
  go();
  await Promise.all([busy, queued, reply]);
  assert.deepEqual(heard, ['first editor.saved', 'first editor.save', 'first editor.saved']);
});

test('the tools of a chat reply are told which tab the chat is in', async () => {
  const tabs: unknown[] = [];
  const host = { dispatcher: { call: async (_call: unknown, _caller: unknown, options: { tab?: string }) => { tabs.push(options.tab); return ok({}); } } } as unknown as McpOperations;
  const assistant = { id: 'reply', role: 'assistant' as const, content: '', createdAt: 1 };
  const run = createRun({ id: 'run', token: 'token', assistant, tab: 'first', redactor: { push: text => text, flush: () => '' }, now: Date.now, timing() {} });
  await chatMcp(host, run, { id: 'demo.document.edit', input: {} });
  assert.deepEqual(tabs, ['first']);
});
