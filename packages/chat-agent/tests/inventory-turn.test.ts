import assert from 'node:assert/strict';
import test from 'node:test';
import { SessionLost, type ProviderStatus } from '@sanaa/contracts';
import { createInventory } from '../src/inventory.js';

type Result = { providers: ProviderStatus[]; env: NodeJS.ProcessEnv };
const result = (auth: ProviderStatus['auth'], mark: string): Result =>
  ({ providers: [{ id: 'claude', installed: true, auth }], env: { MARK: mark } });
const chat = { refresh: false, turn: 'claude' } as const;

/** An inventory on a hand-set clock, whose scans stay open until the test settles them. */
function harness() {
  const scans: { resolve(value: Result): void; reject(error: Error): void }[] = [];
  let time = 1_000_000;
  const inventory = createInventory({}, { now: () => time,
    scanner: () => new Promise<Result>((resolve, reject) => { scans.push({ resolve, reject }); }) });
  async function first(auth: ProviderStatus['auth']) {
    const waiting = inventory(chat);
    scans[0]!.resolve(result(auth, 'first'));
    await waiting;
  }
  return { inventory, scans, first, later: () => { time += 60_001; } };
}

/** Lets a settled scan reach the inventory. */
const settled = () => new Promise(resolve => setImmediate(resolve));

test('an old signed-in result starts the turn at once, with one refresh that the next turn uses', async () => {
  const { inventory, scans, first, later } = harness();
  await first('signed-in');
  later();
  assert.equal((await inventory(chat)).env.MARK, 'first');
  assert.equal((await inventory(chat)).env.MARK, 'first');
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-in', 'second'));
  await settled();
  assert.equal((await inventory(chat)).env.MARK, 'second');
  assert.equal(scans.length, 2);
});

test('a failed background refresh keeps the old result', async () => {
  const { inventory, scans, first, later } = harness();
  await first('signed-in');
  later();
  await inventory(chat);
  scans[1]!.reject(new Error('probe failed'));
  await settled();
  assert.equal((await inventory(chat)).env.MARK, 'first');
  assert.equal(scans.length, 3);
});

test('a CLI that was not signed in waits for a new scan', async () => {
  const { inventory, scans, first } = harness();
  await first('signed-out');
  const waiting = [inventory(chat), inventory(chat)];
  await settled();
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-in', 'second'));
  assert.deepEqual((await Promise.all(waiting)).map(scan => scan.env.MARK), ['second', 'second']);
});

test('with no scan yet the turn waits', async () => {
  const { inventory, scans } = harness();
  let done = false;
  const waiting = inventory(chat).then(() => { done = true; });
  await settled();
  assert.equal(done, false);
  scans[0]!.resolve(result('signed-in', 'first'));
  await waiting;
});

test('the provider picker still waits for a scan once the result is old', async () => {
  const { inventory, scans, first, later } = harness();
  await first('signed-in');
  assert.equal((await inventory({ refresh: false })).env.MARK, 'first');
  later();
  const waiting = inventory({ refresh: false });
  await settled();
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-in', 'second'));
  assert.equal((await waiting).env.MARK, 'second');
});

test('after a failed turn the next one waits for a new scan', async () => {
  const { inventory, scans, first } = harness();
  await first('signed-in');
  inventory.turnFailed({ started: true, cancelled: false, error: new Error('failed') });
  const waiting = inventory(chat);
  await settled();
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-out', 'second'));
  assert.equal((await waiting).providers[0]!.auth, 'signed-out');
});

test('a stopped reply, a refusal before the CLI started, or a lost session leaves the next turn on the last scan', async () => {
  const { inventory, scans, first } = harness();
  await first('signed-in');
  inventory.turnFailed({ started: true, cancelled: true, error: new Error('stopped') });
  inventory.turnFailed({ started: false, cancelled: false, error: new Error('refused') });
  inventory.turnFailed({ started: true, cancelled: false, error: new SessionLost('The CLI exited with code 1.') });
  assert.equal((await inventory(chat)).env.MARK, 'first');
  assert.equal(scans.length, 1);
});

test('a refresh that was running when the turn failed is not accepted', async () => {
  const { inventory, scans, first, later } = harness();
  await first('signed-in');
  later();
  await inventory(chat);
  inventory.turnFailed({ started: true, cancelled: false, error: new Error('failed') });
  const waiting = inventory(chat);
  await settled();
  assert.equal(scans.length, 3);
  scans[2]!.resolve(result('signed-in', 'after'));
  assert.equal((await waiting).env.MARK, 'after');
  // The older refresh ends last and must not take the newer result's place.
  scans[1]!.resolve(result('signed-in', 'before'));
  await settled();
  assert.equal((await inventory(chat)).env.MARK, 'after');
  assert.equal(scans.length, 3);
});
