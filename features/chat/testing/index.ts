import assert from 'node:assert/strict';
import test from 'node:test';
import { providerStatuses, type ChatEvent } from '@sanaa/contracts';
import type { ChatProvider, Turn } from '../src/ports.js';

type Fixture = { provider: ChatProvider; turn: Turn; expected: RegExp; close(): Promise<void> };

export function runChatProviderContractTests(required: { name: string; setup(): Promise<Fixture> }) {
  test(required.name + ' exposes public CLI facts and emits a real tool-console reply', async () => {
    const { provider, turn, expected, close } = await required.setup();
    try {
      const inventory = providerStatuses.parse(await provider.inventory({ refresh: false }));
      assert.deepEqual(inventory.map(row => row.id), ['claude', 'codex', 'opencode', 'gemini']);
      const events: ChatEvent[] = [];
      const result = await provider.run({ turn, signal: AbortSignal.timeout(10_000), emit: event => events.push(event) });
      assert.equal(result.session, undefined, 'The console does not invent model sessions.');
      assert.match(events.map(event => event.kind === 'text' ? event.text : '').join(''), expected);
    } finally { await close(); }
  });
  test(required.name + ' refuses an already stopped run without emitting', async () => {
    const { provider, turn, close } = await required.setup();
    const abort = new AbortController();
    abort.abort(new Error('Cancelled fixture'));
    try {
      await assert.rejects(provider.run({ turn, signal: abort.signal, emit: () => assert.fail('A cancelled run emitted') }), /Cancelled fixture/);
    } finally { await close(); }
  });
}
