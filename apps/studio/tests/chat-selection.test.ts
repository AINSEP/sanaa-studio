import assert from 'node:assert/strict';
import test from 'node:test';
import { useState } from 'react';
import { useChatPane, type ChatPaneAgent } from '@jini-ai/chat/react/chat-pane';
import type { ChatSettings } from '@sanaa/contracts';
import { createApi } from '../src/shared/api.js';
import { useChatControls } from '../src/shared/chat-controls.js';
import { switchFailure } from '../src/shared/chat-providers.js';
import { applyChange } from '../src/shared/chat-settings/selection.js';
import { useChatSettings } from '../src/shared/chat-settings/use-chat-settings.js';
import { runHook } from './run-hook.js';

// Jini's pane listens for page releases; the bare test window has nowhere to listen.
const listeners = { addEventListener() {}, removeEventListener() {} };
Object.assign(globalThis, { window: { HTMLIFrameElement: class {}, ...listeners }, document: { visibilityState: 'visible', ...listeners } });

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';
const model = (id: string) => ({ id, label: id.toUpperCase(), reasoning: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High' }], defaultReasoning: 'low' });
/** No custom ids, so a model that leaves the list really is missing. */
const agents = (...models: string[]): ChatPaneAgent[] => [
  { id: 'local', name: 'Local tool console', available: true },
  { id: 'claude', name: 'Claude Code', available: true, supportsCustomModel: false, models: models.map(model) },
  { id: 'codex', name: 'Codex CLI', available: true, supportsCustomModel: false, models: [model('gpt-one')] },
];

/** The wiring and Jini's own pane hook, over fake settings tools. */
function chat(initial: Record<string, ChatSettings>, { models = ['claude-sonnet-5', 'claude-opus-5'], refuse = () => false }: { models?: string[]; refuse?(): boolean } = {}) {
  const saved: Record<string, ChatSettings> = { ...initial };
  const writes: Record<string, unknown>[] = [];
  const api = createApi(async (_path, init) => {
    const { id, input } = JSON.parse(String(init?.body)) as { id: string; input: { conversationId: string } };
    if (id === 'chat.conversation.settings.set') {
      const { conversationId, ...change } = input;
      writes.push(input);
      if (refuse()) return Response.json({ ok: false, code: 'busy', message: 'Busy.' });
      saved[conversationId] = applyChange(saved[conversationId] ?? {}, change);
    }
    return Response.json({ ok: true, value: { conversationId: input.conversationId, ...saved[input.conversationId] } });
  });
  const world = { conversationId: first, agents: agents(...models) };
  const session = { api, invoke: async () => undefined, setNotice: () => undefined } as never;
  const inventory = { providers: [], selected: 'claude' as const, checking: false, failed: false as const, rescan: async () => undefined };
  const hook = runHook(() => {
    const controls = useChatControls({ session, inventory, conversationId: world.conversationId, enabled: true, t: key => key, mic: null }, {
      useRuntimeHook: () => ({ agents: world.agents, scanningAgents: false, rescanAgents: async () => undefined }) as never,
      useFolderStatusHook: () => ({ available: true }),
    });
    const [transport] = useState(() => ({ startRun: async () => ({ runId: 'r' }), reattachRun: async () => undefined, fetchRunStatus: async () => null, stopRun: async () => undefined }));
    const pane = useChatPane({ transport: transport as never, agents: controls.pane.agents, conversationId: world.conversationId,
      selection: controls.pane.selection, onSelectionChange: controls.pane.onSelectionChange });
    return { controls, pane };
  });
  const settle = async () => { await hook.settle(); hook.rerender(); await hook.settle(); };
  const shown = () => hook.current.pane.selection;
  const sent = () => hook.current.controls.pane.runContext({ prompt: 'x', selection: shown(), workingDirectory: null });
  return { hook, writes, saved, world, settle, shown, sent };
}

test('a stored model that is missing shows the fallback, saves nothing, and comes back with the model', async () => {
  const run = chat({ [first]: { provider: 'claude', model: 'claude-opus-5' } }, { models: ['claude-sonnet-5'] });
  await run.settle();
  assert.equal(run.shown().model, 'claude-sonnet-5');
  assert.equal(run.sent().model, 'claude-sonnet-5', 'The fallback on screen is what runs.');
  assert.deepEqual(run.writes, []);
  run.world.agents = agents('claude-sonnet-5', 'claude-opus-5');
  await run.settle();
  assert.equal(run.shown().model, 'claude-opus-5');
  assert.equal(run.sent().model, 'claude-opus-5');
  run.world.agents = agents('claude-haiku-5');
  await run.settle();
  assert.equal(run.shown().model, 'claude-haiku-5');
  assert.deepEqual(run.writes, []);
  run.hook.unmount();
});

test('a stored alias shows as the model it stands for and saves nothing', async () => {
  const run = chat({ [first]: { provider: 'claude', model: 'opus' } });
  run.world.agents = [{ ...agents()[1]!, models: [model('claude-sonnet-5'), { ...model('opus'), identityKind: 'alias', resolvedId: 'claude-opus-5' }] }];
  await run.settle();
  assert.equal(run.shown().model, 'claude-opus-5');
  assert.equal(run.sent().model, 'claude-opus-5');
  assert.deepEqual(run.writes, []);
  run.hook.unmount();
});

test('with nothing stored a run names no model, and a new list saves nothing', async () => {
  const run = chat({});
  await run.settle();
  assert.equal(run.sent().model, undefined);
  run.world.agents = agents('claude-opus-5');
  await run.settle();
  assert.deepEqual(run.writes, []);
  run.hook.unmount();
});

test('a person\'s model and effort picks are each saved once, and then sent', async () => {
  const run = chat({ [first]: { provider: 'claude' } });
  await run.settle();
  run.hook.current.pane.setSelection({ agentId: 'claude', model: 'claude-opus-5', reasoning: 'low' });
  await run.settle();
  assert.deepEqual(run.writes, [{ provider: 'claude', model: 'claude-opus-5', conversationId: first }]);
  assert.equal(run.sent().model, 'claude-opus-5');
  run.hook.current.pane.setSelection({ agentId: 'claude', model: 'claude-opus-5', reasoning: 'high' });
  await run.settle();
  assert.deepEqual(run.writes.slice(1), [{ provider: 'claude', reasoning: 'high', conversationId: first }]);
  assert.equal(run.sent().reasoning, 'high');
  run.hook.unmount();
});

test('an effort pick while the stored model is missing keeps that model', async () => {
  const run = chat({ [first]: { provider: 'claude', model: 'claude-opus-5' } }, { models: ['claude-sonnet-5'] });
  await run.settle();
  run.hook.current.pane.setSelection({ agentId: 'claude', model: 'claude-sonnet-5', reasoning: 'high' });
  await run.settle();
  assert.deepEqual(run.saved[first], { provider: 'claude', model: 'claude-opus-5', reasoning: 'high' });
  run.hook.unmount();
});

test('picking another CLI saves only the CLI, and drops the old model', async () => {
  const run = chat({ [first]: { provider: 'claude', model: 'claude-opus-5', folder: '/work' } });
  await run.settle();
  run.hook.current.pane.setSelection({ agentId: 'codex', model: 'gpt-one', reasoning: 'low' });
  await run.settle();
  assert.deepEqual(run.writes, [{ provider: 'codex', model: null, reasoning: null, conversationId: first }]);
  assert.deepEqual(run.saved[first], { provider: 'codex', folder: '/work' });
  run.hook.unmount();
});

test('switching conversations reads each one\'s choices and never writes', async () => {
  const run = chat({ [first]: { provider: 'claude', model: 'claude-opus-5' }, [second]: { provider: 'codex', folder: '/work' } });
  await run.settle();
  for (const id of [second, first, second]) {
    run.world.conversationId = id;
    await run.settle();
  }
  assert.equal(run.shown().agentId, 'codex');
  assert.equal(run.sent().workingDirectory, '/work');
  assert.equal(run.hook.current.controls.pane.className, 'studio-chat-has-folder');
  assert.deepEqual(run.writes, []);
  run.hook.unmount();
});

test('a refused save goes back to the saved choice and says the switch failed', async () => {
  let refuse = false;
  const run = chat({ [first]: { provider: 'claude', model: 'claude-opus-5' } }, { refuse: () => refuse });
  await run.settle();
  refuse = true;
  run.hook.current.pane.setSelection({ agentId: 'codex' });
  await run.settle();
  assert.equal(run.shown().agentId, 'claude');
  assert.equal(run.shown().model, 'claude-opus-5');
  assert.deepEqual(run.writes, [{ provider: 'codex', model: null, reasoning: null, conversationId: first }]);
  assert.deepEqual(run.saved[first], { provider: 'claude', model: 'claude-opus-5' });
  assert.equal(run.sent().model, 'claude-opus-5');
  assert.match(switchFailure(run.hook.current.controls.failed)!, /could not switch the CLI/);
  run.hook.unmount();
});

test('an earlier refused pick does not undo a later one that saved', async () => {
  let calls = 0;
  const run = chat({ [first]: { provider: 'claude' } }, { refuse: () => ++calls === 1 });
  await run.settle();
  run.hook.current.pane.setSelection({ agentId: 'codex' });
  run.hook.current.pane.setSelection({ agentId: 'local' });
  await run.settle();
  assert.equal(run.shown().agentId, 'local');
  assert.equal(run.hook.current.controls.failed, false);
  run.hook.unmount();
});

/** The settings hook over a server whose replies to one tool wait to be let go. Reads answer with what was stored when asked. */
function heldSettings(tool: 'get' | 'set') {
  const saved: Record<string, ChatSettings> = { [first]: { provider: 'claude' }, [second]: { provider: 'claude' } };
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const api = createApi(async (_path, init) => {
    const { id, input } = JSON.parse(String(init?.body)) as { id: string; input: { conversationId: string } };
    const { conversationId, ...change } = input;
    if (id === 'chat.conversation.settings.set') saved[conversationId] = applyChange(saved[conversationId] ?? {}, change);
    const value = { conversationId, ...saved[conversationId] };
    if (id === 'chat.conversation.settings.' + tool) await held;
    return Response.json({ ok: true, value });
  });
  const open = { conversationId: first };
  const hook = runHook(() => useChatSettings({ api, conversationId: open.conversationId }));
  const settle = async () => { await hook.settle(); hook.rerender(); await hook.settle(); };
  return { hook, open, release, settle };
}

test('a chat read while another chat is still saving loads', async () => {
  const run = heldSettings('set');
  await run.settle();
  run.hook.current.save({ provider: 'codex' });
  run.open.conversationId = second;
  await run.settle();
  assert.equal(run.hook.current.loaded, true);
  assert.deepEqual(run.hook.current.stored, { provider: 'claude' });
  run.release();
  await run.settle();
  run.hook.unmount();
});

test('a pick made while the same chat is being read wins over what was read', async () => {
  const run = heldSettings('get');
  await run.settle();
  run.hook.current.save({ provider: 'codex' });
  await run.settle();
  run.release();
  await run.settle();
  assert.deepEqual(run.hook.current.stored, { provider: 'codex' });
  run.hook.unmount();
});
