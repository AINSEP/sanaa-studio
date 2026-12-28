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

type Scanned = { providers: ProviderStatus[]; env: NodeJS.ProcessEnv };
const row = (id: ProviderStatus['id'], auth: ProviderStatus['auth']): ProviderStatus => ({ id, installed: true, auth });
const checking = (id: ProviderStatus['id']): ProviderStatus => ({ id, installed: false, auth: 'unknown', checking: true });
const scanned = (mark: string, ...providers: ProviderStatus[]): Scanned => ({ providers, env: { MARK: mark } });
const codex = { refresh: false, turn: 'codex' } as const;

/** An inventory whose scans publish and end only when the test says. */
function openScans() {
  const scans: { publish(value: Scanned): Promise<void>; end(value: Scanned): Promise<void> }[] = [];
  const inventory = createInventory({}, { scanner: (_base, _driver, { publish }) => new Promise<Scanned>(resolve => {
    scans.push({
      publish: async value => { publish(value); await settled(); },
      end: async value => { resolve(value); await settled(); },
    });
  }) });
  /** A read, and the mark of the answer it has had so far. */
  function ask(query: Parameters<typeof inventory>[0]) {
    const seen: { mark?: string } = {};
    void inventory(query).then(scan => { seen.mark = scan.env.MARK; });
    return seen;
  }
  return { inventory, scans, ask };
}

test('a cold turn starts on the early answer while the other checks are still open', async () => {
  const { scans, ask } = openScans();
  const turn = ask(codex);
  await settled();
  await scans[0]!.publish(scanned('early', row('codex', 'signed-in'), checking('claude')));
  assert.equal(turn.mark, 'early');
  const next = ask(codex);
  await settled();
  assert.equal(next.mark, 'early', 'A turn arriving later is told at once.');
  assert.equal(scans.length, 1);
});

test('a turn whose CLI is signed out or still being checked early waits for the whole scan', async () => {
  for (const early of [row('codex', 'signed-out'), row('codex', 'unknown'), checking('codex')]) {
    const { scans, ask } = openScans();
    const turn = ask(codex);
    await settled();
    await scans[0]!.publish(scanned('early', early, row('claude', 'signed-in')));
    assert.equal(turn.mark, undefined, early.auth);
    await scans[0]!.end(scanned('whole', row('codex', 'signed-in')));
    assert.equal(turn.mark, 'whole');
  }
});

test('an external driver turn waits for the whole scan', async () => {
  const { scans, ask } = openScans();
  const turn = ask({ refresh: false, turn: 'external-driver' });
  await settled();
  await scans[0]!.publish(scanned('early', row('external-driver', 'signed-in')));
  assert.equal(turn.mark, undefined);
  await scans[0]!.end(scanned('whole', row('external-driver', 'signed-in')));
  assert.equal(turn.mark, 'whole');
});

test('after a failed turn neither a turn nor an early read is answered by the older scan', async () => {
  const { inventory, scans, ask } = openScans();
  const signedIn = (mark: string) => scanned(mark, row('codex', 'signed-in'), checking('claude'));
  const first = ask(codex);
  await settled();
  await scans[0]!.publish(signedIn('older'));
  assert.equal(first.mark, 'older');
  inventory.turnFailed({ started: true, cancelled: false, error: new Error('failed') });
  // The older scan is still running and its early answer is still at hand.
  const turn = ask(codex);
  const read = ask({ refresh: false, early: true });
  await settled();
  await scans[0]!.publish(signedIn('older'));
  await scans[0]!.end(signedIn('older'));
  assert.deepEqual([turn.mark, read.mark], [undefined, undefined]);
  assert.equal(scans.length, 2);
  await scans[1]!.publish(signedIn('newer'));
  assert.deepEqual([turn.mark, read.mark], ['newer', 'newer']);
});

test('a recheck during a scan is answered only by a scan started after it, early or whole', async () => {
  const { scans, ask } = openScans();
  ask({ refresh: false });
  await settled();
  await scans[0]!.publish(scanned('older', row('codex', 'signed-in'), checking('claude')));
  // The owner signs out, then asks for a recheck while the first scan is still running.
  const early = ask({ refresh: true, early: true });
  const whole = ask({ refresh: true });
  await settled();
  await scans[0]!.end(scanned('older', row('codex', 'signed-in')));
  assert.deepEqual([early.mark, whole.mark], [undefined, undefined]);
  assert.equal(scans.length, 2, 'Both rechecks share one follow-up scan.');
  await scans[1]!.publish(scanned('newer-early', row('codex', 'signed-out'), checking('claude')));
  assert.deepEqual([early.mark, whole.mark], ['newer-early', undefined]);
  await scans[1]!.end(scanned('newer', row('codex', 'signed-out')));
  assert.equal(whole.mark, 'newer');
});
