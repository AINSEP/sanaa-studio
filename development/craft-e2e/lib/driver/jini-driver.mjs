import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Adapter from the runner's driver port to Jini's `jini-driver` CLI (packages/agent-runtime/docs/external-driver.md).
// The CLI finds the run's private loopback ticket in JINI_DRIVER_DIR by JINI_DRIVER_RUN_ID and sends its bearer itself,
// so no token passes through this process, the case artifacts, prompts or command arguments. Studio's server and this
// runner must share JINI_DRIVER_DIR and the OS user. The default directory is per user, so a shared default works too.
const cli = process.env.JINI_DRIVER_BIN
  ?? fileURLToPath(new URL('../../../../node_modules/.bin/jini-driver', import.meta.url));

/** The chat options that select Jini's external driver for a Studio turn, and a driver bound to that run. */
export async function driverForRun({ runId, signal }) {
  const env = { ...process.env, JINI_DRIVER_RUN_ID: runId };
  const run = args => invoke(args, { env, signal });
  return {
    chatOptions: { provider: 'external-driver' },
    driver: {
      nextTurn: async () => turnOf(await run(['next'])),
      reply: async (step, answer) => { await run(replyArguments(step, answer)); },
      toolResults: async step => (await settled(() => run(['result', step]), signal)).results,
    },
  };
}

/** A step object becomes a runner turn. `{"pending":true}` (an empty 20 s poll) means no step yet. */
function turnOf(value) {
  if (value.pending === true) return null;
  return { turnId: value.step, messages: value.messages, tools: value.tools };
}

/** The CLI submits one tool call per step, so a batch is refused here with a clear message. */
function replyArguments(step, answer) {
  if ('text' in answer) return ['reply', step, answer.text];
  if (answer.toolCalls.length !== 1) throw new Error('jini-driver accepts exactly one tool call per step; reply with a single call.');
  const [{ name, input }] = answer.toolCalls;
  return ['tool', step, name, JSON.stringify(input)];
}

/** Repeats a read that returned `{"pending":true}`. The mailbox already waits up to 20 s per read. */
async function settled(read, signal) {
  for (;;) {
    signal.throwIfAborted();
    const value = await read();
    if (value.pending !== true) return value;
  }
}

/** One CLI call: one JSON value on stdout, exit 1 with `{"error":"<code>"}` on failure. */
function invoke(args, { env, signal }) {
  return new Promise((resolve, reject) => {
    execFile(cli, args, { env, signal, timeout: 35_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      const value = parse(stdout);
      if (!error && value !== undefined) return resolve(value);
      reject(new Error('jini-driver ' + args[0] + ' failed: ' + (value?.error ?? error?.code ?? 'unreadable output')));
    });
  });
}

function parse(stdout) {
  try { return JSON.parse(stdout); } catch { return undefined; }
}
