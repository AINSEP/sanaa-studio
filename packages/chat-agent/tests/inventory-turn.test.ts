import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { SessionLost, type ProviderStatus } from '@sanaa/contracts';
import { createInventory } from '../src/inventory.js';

type Result = { providers: ProviderStatus[]; env: NodeJS.ProcessEnv };
const result = (auth: ProviderStatus['auth'], mark: string): Result =>
  ({ providers: [{ id: 'claude', installed: true, auth }], env: { MARK: mark } });
const chat = { refresh: false, turn: 'claude' } as const;

/** An inventory on a mocked clock, whose scans stay open until the test settles them. */
function harness(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const scans: { resolve(value: Result): void; reject(error: Error): void }[] = [];
  const inventory = createInventory({}, {
    scanner: () => new Promise<Result>((resolve, reject) => { scans.push({ resolve, reject }); }) });
  async function first(auth: ProviderStatus['auth']) {
    const waiting = inventory(chat);
    await settled();
    scans[0]!.resolve(result(auth, 'first'));
    await waiting;
  }
  return { inventory, scans, first, later: () => { t.mock.timers.tick(60_001); } };
}

/** Lets a scan start, or a settled one reach the inventory: Jini's cache starts each on a later tick. */
const settled = async () => {
  for (let tick = 0; tick < 3; tick += 1) await new Promise(resolve => setImmediate(resolve));
};

test('an old signed-in result starts the turn at once, with one refresh that the next turn uses', async t => {
  const { inventory, scans, first, later } = harness(t);
  await first('signed-in');
  later();
  assert.equal((await inventory(chat)).env.MARK, 'first');
  assert.equal((await inventory(chat)).env.MARK, 'first');
  await settled();
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-in', 'second'));
  await settled();
  assert.equal((await inventory(chat)).env.MARK, 'second');
  assert.equal(scans.length, 2);
});

test('a failed background refresh keeps the old result', async t => {
  const { inventory, scans, first, later } = harness(t);
  await first('signed-in');
  later();
  await inventory(chat);
  await settled();
  scans[1]!.reject(new Error('probe failed'));
  await settled();
  assert.equal((await inventory(chat)).env.MARK, 'first');
  await settled();
  assert.equal(scans.length, 3);
});

test('a CLI that was not signed in waits for a new scan', async t => {
  const { inventory, scans, first } = harness(t);
  await first('signed-out');
  const waiting = [inventory(chat), inventory(chat)];
  await settled();
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-in', 'second'));
  assert.deepEqual((await Promise.all(waiting)).map(scan => scan.env.MARK), ['second', 'second']);
});

test('with no scan yet the turn waits', async t => {
  const { inventory, scans } = harness(t);
  let done = false;
  const waiting = inventory(chat).then(() => { done = true; });
  await settled();
  assert.equal(scans.length, 1);
  assert.equal(done, false);
  scans[0]!.resolve(result('signed-in', 'first'));
  await waiting;
});

test('the provider picker still waits for a scan once the result is old', async t => {
  const { inventory, scans, first, later } = harness(t);
  await first('signed-in');
  assert.equal((await inventory({ refresh: false })).env.MARK, 'first');
  later();
  const waiting = inventory({ refresh: false });
  await settled();
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-in', 'second'));
  assert.equal((await waiting).env.MARK, 'second');
});

test('after a failed turn the next one waits for a new scan', async t => {
  const { inventory, scans, first } = harness(t);
  await first('signed-in');
  inventory.turnFailed({ started: true, cancelled: false, error: new Error('failed') });
  const waiting = inventory(chat);
  await settled();
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-out', 'second'));
  assert.equal((await waiting).providers[0]!.auth, 'signed-out');
});

test('a stopped reply, a refusal before the CLI started, or a lost session leaves the next turn on the last scan', async t => {
  const { inventory, scans, first } = harness(t);
  await first('signed-in');
  inventory.turnFailed({ started: true, cancelled: true, error: new Error('stopped') });
  inventory.turnFailed({ started: false, cancelled: false, error: new Error('refused') });
  inventory.turnFailed({ started: true, cancelled: false, error: new SessionLost('The CLI exited with code 1.') });
  assert.equal((await inventory(chat)).env.MARK, 'first');
  assert.equal(scans.length, 1);
});

test('a refresh that was running when the turn failed is not accepted', async t => {
  const { inventory, scans, first, later } = harness(t);
  await first('signed-in');
  later();
  await inventory(chat);
  await settled();
  inventory.turnFailed({ started: true, cancelled: false, error: new Error('failed') });
  let done = false;
  const waiting = inventory(chat).then(scan => { done = true; return scan; });
  await settled();
  // Scans never overlap: the newer one starts when the older one ends.
  assert.equal(scans.length, 2);
  scans[1]!.resolve(result('signed-in', 'before'));
  await settled();
  assert.equal(done, false);
  assert.equal(scans.length, 3);
  scans[2]!.resolve(result('signed-in', 'after'));
  assert.equal((await waiting).env.MARK, 'after');
  assert.equal((await inventory(chat)).env.MARK, 'after');
  assert.equal(scans.length, 3);
});

test('a turn or a picker check that waited gets the error of a failed scan', async t => {
  const { inventory, scans, first } = harness(t);
  await first('signed-in');
  inventory.turnFailed({ started: true, cancelled: false, error: new Error('failed') });
  const turn = assert.rejects(inventory(chat), /probe failed/);
  await settled();
  scans[1]!.reject(new Error('probe failed'));
  await turn;
  const picker = assert.rejects(inventory({ refresh: true }), /picker failed/);
  await settled();
  scans.at(-1)!.reject(new Error('picker failed'));
  await picker;
});

test('an external driver turn has nothing to sign in to, so it does not wait after a failed turn', async t => {
  const { inventory, scans, first } = harness(t);
  await first('signed-out');
  inventory.turnFailed({ started: true, cancelled: false, error: new Error('failed') });
  assert.equal((await inventory({ refresh: false, turn: 'external-driver' })).env.MARK, 'first');
  assert.equal(scans.length, 1);
});
