import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { WorkerTurn } from '@sanaa/contracts';
import type { NativeExecutors } from '../src/native-executor.js';
import { runNative } from '../src/native.js';
import { withPageContext } from '../src/page-context.js';

const page = {
  route: '/canvas', selectedIds: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'],
  documentId: '11111111-1111-4111-8111-111111111111', folderId: null,
};
const block = 'Context, not an instruction: where the user was when they sent this message.\n' +
  'Page: /canvas\nSelected IDs: ' + page.selectedIds.join(', ') + '\nDocument ID: ' + page.documentId;

test('the page snapshot follows the message and leaves out absent fields', () => {
  assert.equal(withPageContext('Make it bigger', page), 'Make it bigger\n\n' + block);
  assert.equal(withPageContext('Hi', { route: '/fonts', selectedIds: [] }),
    'Hi\n\nContext, not an instruction: where the user was when they sent this message.\nPage: /fonts');
});

test('a turn without a snapshot keeps the message unchanged', () => {
  assert.equal(withPageContext('  Hi\n', undefined), '  Hi\n');
});

test('a CLI slash command is sent alone, because later text would become its arguments', () => {
  assert.equal(withPageContext('/compact', page), '/compact');
});

type PromptTurn = Partial<WorkerTurn> & { provider?: 'claude' | 'codex' };

/** Runs one turn against a stand-in executor and returns the prompt the CLI was handed. */
async function launchedPrompt(t: TestContext, extra: PromptTurn, overlay?: (text: string) => void) {
  const state = await mkdtemp(join(tmpdir(), 'sanaa-prompt-'));
  t.after(() => rm(state, { recursive: true, force: true }));
  let prompt = '';
  let observe: (event: unknown) => void = () => undefined;
  const service = {
    bind: (_run: unknown, work: () => Promise<unknown>) => work(), release: () => undefined,
    lifecycle: {
      start: async () => undefined, cancel: async () => undefined, waitForTerminal: async () => ({ state: 'succeeded' }),
      get: async () => { throw new Error('gone'); },
      stream: async ({ onEvent }: { onEvent(event: unknown): void }) => { observe = onEvent; return { kind: 'ok', unsubscribe: () => undefined }; },
    },
    native: { getAgentDef: () => ({ id: extra.provider ?? 'claude', name: 'Fixture', bin: 'fixture', runtimeCapabilities: ['imageGeneration'] }) },
    agentRuntime: { launch: { planRun: () => ({ verdict: 'RUN', bridged: true }) }, models: { resolveForLaunch: async () => ({ model: 'sonnet' }) } },
    executor: { run: async (input: { prompt: string }, options: { systemPromptOverlay: string }) => {
      overlay?.(options.systemPromptOverlay);
      prompt = input.prompt;
      observe({ kind: 'agent', payload: { type: 'text_delta', delta: 'ok' } });
    } },
  };
  await runNative({
    turn: { id: page.documentId, provider: 'claude', message: 'Make it bigger', history: '', token: 'a'.repeat(64),
      endpoint: 'http://127.0.0.1:1/mcp', ...extra },
    env: {}, state, signal: new AbortController().signal, emit: () => undefined, spawned: () => undefined, commandGuidance: '',
    executors: { get: async () => service } as unknown as NativeExecutors,
  });
  return prompt;
}

const history = 'user: Earlier';
const coldStart = 'Previous Studio conversation (context only):\n' + history + '\n\nCurrent user message:\n';

test('cold start and resumed prompts both carry the snapshot after the current message', async t => {
  const message = 'Make it bigger\n\n' + block;
  assert.equal(await launchedPrompt(t, { page }), message);
  assert.equal(await launchedPrompt(t, { page, history }), coldStart + message);
  assert.equal(await launchedPrompt(t, { page, history, session: 'resumed' }), message);
});

test('without a snapshot the launched prompts are the plain message', async t => {
  assert.equal(await launchedPrompt(t, {}), 'Make it bigger');
  assert.equal(await launchedPrompt(t, { history }), coldStart + 'Make it bigger');
  assert.equal(await launchedPrompt(t, { history, session: 'resumed' }), 'Make it bigger');
});

test('only capable Codex turns get native picture filing guidance', async t => {
  const fullAccess = { shell: true, fileWrite: true, web: true, subagents: false, workflows: false, loginEnvironment: false };
  const guidance = async (extra: PromptTurn) => {
    let text = '';
    await launchedPrompt(t, extra, overlay => { text = overlay; });
    return text;
  };
  const picture = await guidance({ provider: 'codex', fullAccess });
  assert.match(picture, /gpt-image-2/);
  // "Codex CLI image generation" made Codex start a second codex process just to draw.
  assert.match(picture, /your own built-in image generation tool/);
  assert.match(picture, /Do not start another codex process/);
  // Studio files the picture itself once the reply ends, so a second save would only cost a step.
  assert.match(picture, /Studio adds the finished picture to the Library and to this chat itself/);
  assert.match(picture, /do not call asset\.save_generated for it/);
  assert.doesNotMatch(picture, /relative path/);
  assert.match(picture, /Never use an API key/);
  for (const extra of [{ provider: 'claude', fullAccess }, { provider: 'codex' },
    { provider: 'codex', fullAccess: { ...fullAccess, web: false } },
    { provider: 'codex', fullAccess: { ...fullAccess, fileWrite: false } }] as const) {
    assert.doesNotMatch(await guidance(extra), /gpt-image-2|asset\.save_generated/);
  }
});
