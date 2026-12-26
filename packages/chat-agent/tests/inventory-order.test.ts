import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProviderStatus } from '@sanaa/contracts';
import { checkProviders, createInventory } from '../src/inventory.js';

const signedIn = (id: ProviderStatus['id']): ProviderStatus => ({ id, installed: true, auth: 'signed-in' });
const settled = async () => {
  for (let tick = 0; tick < 3; tick += 1) await new Promise(resolve => setImmediate(resolve));
};

/** Checks that stay open until the test answers them, in the order they were asked. */
function openChecks() {
  const asked: string[] = [];
  const answers = new Map<string, () => void>();
  const check = (id: ProviderStatus['id']) => new Promise<ProviderStatus>(resolve => {
    asked.push(id);
    answers.set(id, () => resolve(signedIn(id)));
  });
  return { asked, check, answer: async (id: string) => { answers.get(id)!(); await settled(); } };
}

test('the selected CLI is checked alone and published before the others are asked', async () => {
  const { asked, check, answer } = openChecks();
  const published: ProviderStatus[][] = [];
  const all = checkProviders(check, { first: 'codex', publish: rows => published.push(rows) });
  await settled();
  assert.deepEqual(asked, ['codex']);
  assert.deepEqual(published, []);
  await answer('codex');
  assert.deepEqual(published, [[{ id: 'claude', installed: false, auth: 'unknown', checking: true }, signedIn('codex'),
    { id: 'opencode', installed: false, auth: 'unknown', checking: true }]]);
  assert.deepEqual(asked, ['codex', 'claude', 'opencode']);
  await answer('claude');
  await answer('opencode');
  assert.deepEqual(await all, ['claude', 'codex', 'opencode'].map(id => signedIn(id as ProviderStatus['id'])));
  assert.equal(published.length, 1);
});

test('with no CLI selected they are all checked together', async () => {
  for (const first of [undefined, 'local', 'gemini'] as const) {
    const { asked, check } = openChecks();
    void checkProviders(check, { first, publish: () => assert.fail('There is no CLI to show early.') });
    await settled();
    assert.deepEqual(asked, ['claude', 'codex', 'opencode'], String(first));
  }
});

test('an early read answers with the selected CLI while the scan runs on, and a later read has them all', async () => {
  const partial: ProviderStatus[] = [signedIn('codex'), { id: 'claude', installed: false, auth: 'unknown', checking: true }];
  const whole = [signedIn('codex'), signedIn('claude')];
  const scans: { first: string | undefined; publish(): void; end(): void }[] = [];
  const inventory = createInventory({}, { scanner: (_base, _driver, { first, publish }) => new Promise(resolve => {
    scans.push({ first, publish: () => publish({ providers: partial, env: {} }), end: () => resolve({ providers: whole, env: {} }) });
  }) });

  const early = inventory({ refresh: false, first: 'codex', early: true });
  await settled();
  assert.equal(scans[0]!.first, 'codex');
  scans[0]!.publish();
  assert.deepEqual((await early).providers, partial);
  assert.deepEqual((await inventory({ refresh: false, early: true })).providers, partial, 'A caller arriving later is told at once.');
  const later = inventory({ refresh: false });
  scans[0]!.end();
  assert.deepEqual((await later).providers, whole);

  // A recheck: the last result is still fresh, but the second read waits for the new one.
  const again = inventory({ refresh: true, early: true });
  await settled();
  assert.equal(scans[1]!.first, 'codex', 'The selection is remembered.');
  scans[1]!.publish();
  assert.deepEqual((await again).providers, partial);
  let done = false;
  const rest = inventory({ refresh: false }).then(scan => { done = true; return scan; });
  await settled();
  assert.equal(done, false);
  scans[1]!.end();
  assert.deepEqual((await rest).providers, whole);
});
