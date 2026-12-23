import type { ActionFailureReporter } from '@jini-ai/core/errors/reporter';

export type CrashSource = { moduleId: string; version: string; reporter: Pick<ActionFailureReporter, 'record'> };

/** How long a console line waits for the trap it explains. A panic hook runs just before the trap. */
const followMs = 1000;
/** A broken editor can fail on every animation frame, so one load of its frame records only this many. */
const perLoad = 5;
const isPanic = (text: string) => text.includes('panicked at');
/** The panic hook appends the JavaScript stack to its message. */
const splitPanic = (text: string) => {
  const [message = '', stack] = text.split(/\n\s*Stack:\s*\n/);
  return { message: message.trim(), stack: stack?.trim() };
};

export type CrashLog = ReturnType<typeof createCrashLog>;

/** The crashes of one load of an editor's frame: a Rust panic joins the trap after it, and repeats are dropped. */
export function createCrashLog(source: CrashSource) {
  const seen = new Set<string>();
  let count = 0;
  let held: { text: string; timer: ReturnType<typeof setTimeout> } | undefined;
  function record(error: Error, panic?: string) {
    const plain = error.name + ': ' + error.message;
    const key = panic ? plain + '\n' + panic : plain;
    if (seen.has(key) || count >= perLoad) return;
    count += 1;
    // Later traps without the panic text, and the same panic caught by the editor, are this crash again.
    seen.add(key).add(plain);
    if (panic) seen.add('RustPanic: ' + panic);
    send(source, { error, panic });
  }
  function release() {
    if (!held) return;
    const { text, timer } = held;
    clearTimeout(timer);
    held = undefined;
    return text;
  }
  /** No trap followed. A panic the editor caught is still a crash; any other console line is not. */
  function flush() {
    const text = release();
    if (text && isPanic(text)) record(panicError(text));
  }
  return {
    flush,
    /** A line the editor wrote to `console.error`. A waiting panic is not displaced by what follows it. */
    note(text: string) {
      if (held && isPanic(held.text)) return;
      release();
      held = { text, timer: setTimeout(flush, followMs) };
    },
    failed(value: unknown, location?: string) {
      const error = ownError(value, location);
      const text = isTrap(error) ? release() : undefined;
      record(error, text === undefined ? undefined : splitPanic(text).message);
    },
  };
}

function send({ moduleId, version, reporter }: CrashSource, { error, panic }: { error: Error; panic: string | undefined }) {
  const words = [`${moduleId} ${version}: ${error.name}: ${error.message}`, ...(panic ? [panic] : [])];
  const report = new Error(words.join('\n'));
  report.name = error.name;
  report.stack = error.stack;
  const failure = { error: report, step: `Run the ${moduleId} editor`, operation: 'editor.crash' };
  reporter.record(failure, { attributes: { module: moduleId, version } });
}

function panicError(text: string) {
  const { message, stack } = splitPanic(text);
  return build({ name: 'RustPanic', message, stack });
}

const isTrap = (error: Error) => error.name === 'RuntimeError' || /unreachable/i.test(error.message);

function build({ name, message, stack }: { name: string; message: string; stack: string | undefined }) {
  const error = new Error(message);
  error.name = name;
  error.stack = stack;
  return error;
}

/**
 * An Error of this window. The frame's own is not `instanceof Error` here, so Jini's reporter would drop its
 * message and stack. A value with no message is an event's text or a rejection's reason.
 */
function ownError(value: unknown, location: string | undefined) {
  const thrown = (typeof value === 'object' && value !== null ? value : {}) as { name?: unknown; message?: unknown; stack?: unknown };
  if (typeof thrown.message !== 'string') return fromText(value, location);
  const name = typeof thrown.name === 'string' ? thrown.name : 'Error';
  return build({ name, message: thrown.message, stack: typeof thrown.stack === 'string' ? thrown.stack : location });
}

function fromText(value: unknown, location: string | undefined) {
  if (typeof value === 'object' || typeof value === 'function') return build({ name: 'Error', message: 'A non-error value was thrown.', stack: location });
  // An error event with no error object reads like `Uncaught RuntimeError: unreachable`.
  const [, name = 'Error', message = ''] = /^(?:Uncaught )?(?:(\w*Error): )?([\s\S]*)$/.exec(String(value)) ?? [];
  return build({ name, message, stack: location });
}
