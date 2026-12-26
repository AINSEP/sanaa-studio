import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import type { CrashSource } from '../src/editor-frame/crashes/record.js';
import { watchEditorCrashes } from '../src/editor-frame/crashes/watch.js';
import { startPageEvents } from '../src/page-events/index.js';

type Recorded = { message: string; name: string; stack: string | undefined; attributes: unknown };
const panic = 'panicked at src/app.rs:10:5:\nindex out of bounds\n\nStack:\n\nError\n    at hook (editor.wasm)\n';
const trap = () => runInNewContext('new WebAssembly.RuntimeError("unreachable")') as Error;

function fakeWindow() {
  const printed: unknown[][] = [];
  const console = { error: (...args: unknown[]) => { printed.push(args); } };
  return Object.assign(new EventTarget(), { console, printed });
}
const fakeFrame = (child: unknown) => Object.assign(new EventTarget(), { contentWindow: child });

function watched(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const records: Recorded[] = [];
  const reporter = {
    record({ error }: { error: Error }, { attributes }: { attributes: unknown }) {
      records.push({ message: error.message, name: error.name, stack: error.stack, attributes });
    },
  } as unknown as CrashSource['reporter'];
  const child = fakeWindow();
  const frame = fakeFrame(child);
  const stop = watchEditorCrashes(frame, { moduleId: 'craft', version: '1.2.0', reporter });
  return { records, child, frame, stop, wait: () => context.mock.timers.tick(1000) };
}

function fail(child: EventTarget, fields: Record<string, unknown>, type = 'error') {
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  child.dispatchEvent(event);
  assert.equal(event.defaultPrevented, false);
}

test("another window's error keeps the message and stack frames while masking the stack headline", async () => {
  const bodies: string[] = [];
  const events = startPageEvents(new EventTarget(), { fetch: async (_path, input) => {
    bodies.push(String(input?.body));
    return new Response('{}');
  } });
  const child = fakeWindow();
  const stop = watchEditorCrashes(fakeFrame(child), { moduleId: 'craft', version: '1.2.0', reporter: events.reporter });
  const thrown = runInNewContext('new TypeError("no canvas")') as Error;
  assert.equal(thrown instanceof Error, false);
  fail(child, { error: thrown });
  await events.flush();
  stop();
  const sent = JSON.parse(bodies[0]!) as { error: { message: string; stack?: string }; context: { attributes: unknown } }[];
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.error.message, /craft 1\.2\.0: TypeError: no canvas/);
  assert.equal(sent[0]!.error.stack, thrown.stack?.replace(/^.*(?=\n)/, 'Error'));
  assert.doesNotMatch(sent[0]!.error.stack ?? '', /no canvas/);
  assert.deepEqual(sent[0]!.context.attributes, { module: 'craft', version: '1.2.0' });
});

test('a Rust panic is joined to the trap that follows it, as one record', context => {
  const { records, child, wait } = watched(context);
  child.console.error(panic);
  const thrown = trap();
  fail(child, { error: thrown });
  wait();
  assert.equal(records.length, 1);
  assert.equal(records[0]!.name, 'RuntimeError');
  assert.equal(records[0]!.message, 'craft 1.2.0: RuntimeError: unreachable\npanicked at src/app.rs:10:5:\nindex out of bounds');
  assert.equal(records[0]!.stack, thrown.stack);
  assert.deepEqual(records[0]!.attributes, { module: 'craft', version: '1.2.0' });
});

test('a panic the editor caught is reported once, even with console lines after it', context => {
  const { records, child, wait } = watched(context);
  child.console.error(panic);
  child.console.error('the editor could not start');
  assert.equal(records.length, 0);
  wait();
  child.console.error(panic);
  wait();
  assert.equal(records.length, 1);
  assert.equal(records[0]!.name, 'RustPanic');
  assert.match(records[0]!.message, /index out of bounds$/);
  assert.match(records[0]!.stack ?? '', /at hook \(editor\.wasm\)/);
});

test('a repeat is recorded once and one load of the frame records only a few failures', context => {
  const { records, child } = watched(context);
  for (let frame = 0; frame < 100; frame++) fail(child, { error: trap() });
  assert.equal(records.length, 1);
  for (let frame = 0; frame < 100; frame++) fail(child, { error: new Error(`failure ${frame}`) });
  assert.equal(records.length, 5);
});

test('an ordinary console line passes through and is not reported', context => {
  const { records, child, stop, wait } = watched(context);
  const detail = { retry: 1 };
  child.console.error('could not load a font', detail);
  wait();
  stop();
  assert.deepEqual(child.printed, [['could not load a font', detail]]);
  assert.equal(records.length, 0);
});

test('a rejection without an Error and an event with only a message are recorded', context => {
  const { records, child } = watched(context);
  fail(child, { reason: { code: 7 } }, 'unhandledrejection');
  fail(child, { reason: 'offline' }, 'unhandledrejection');
  fail(child, { error: null, message: 'Uncaught RangeError: too deep', filename: '/editors/app.js', lineno: 3, colno: 9 });
  assert.deepEqual(records.map(record => record.message), [
    'craft 1.2.0: Error: A non-error value was thrown.',
    'craft 1.2.0: Error: offline',
    'craft 1.2.0: RangeError: too deep',
  ]);
  assert.equal(records[2]!.stack, 'at /editors/app.js:3:9');
});

test('each load of the frame is watched again, and leaving it restores the console', context => {
  const { records, child, frame, stop } = watched(context);
  fail(child, { error: trap() });
  const next = fakeWindow();
  const original = next.console.error;
  frame.contentWindow = next;
  frame.dispatchEvent(new Event('load'));
  fail(child, { error: new Error('from the old document') });
  fail(next, { error: trap() });
  assert.equal(records.length, 2);
  stop();
  assert.equal(next.console.error, original);
  fail(next, { error: new Error('after leaving') });
  assert.equal(records.length, 2);
});

test('a waiting panic is not lost when the frame reloads', context => {
  const { records, child, frame } = watched(context);
  child.console.error(panic);
  frame.dispatchEvent(new Event('load'));
  assert.equal(records.length, 1);
});

test("a frame showing another origin's page is left alone without throwing", context => {
  const { records, child, frame, stop } = watched(context);
  frame.contentWindow = new Proxy(fakeWindow(), { get: () => { throw new Error('SecurityError'); } });
  assert.doesNotThrow(() => { frame.dispatchEvent(new Event('load')); stop(); });
  fail(child, { error: trap() });
  assert.equal(records.length, 0);
});
