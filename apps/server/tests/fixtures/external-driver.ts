import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { TestContext } from 'node:test';
import { promisify } from 'node:util';
import { z } from 'zod';

const run = promisify(execFile);
const manifest = resolve('packages/chat-agent/node_modules/@jini-ai/agent-runtime/package.json');

/** Set or unset process variables for one test. The chat client reads them when it starts its worker. */
export function environment(context: TestContext, values: Record<string, string | undefined>) {
  const assign = (entries: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(entries)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  context.after(() => assign(previous));
  assign(values);
}

/** An owner-only ticket directory with the driver opted in. */
export async function optedIn(context: TestContext, values: Record<string, string | undefined> = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'studio-driver-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  environment(context, { JINI_EXTERNAL_DRIVER: '1', JINI_DRIVER_DIR: directory, NODE_ENV: undefined, ...values });
  return directory;
}

const step = z.object({ runId: z.string(), step: z.string(),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
  tools: z.array(z.object({ id: z.string(), description: z.string(), inputSchema: z.object({ type: z.literal('object') }) })),
  results: z.array(z.object({ name: z.string(), content: z.unknown() })) });

/** Jini's `jini-driver` CLI, run as an outside process would run it. */
export async function driverCli({ directory, runId }: { directory: string; runId: string }) {
  const { bin } = z.object({ bin: z.object({ 'jini-driver': z.string() }) }).parse(JSON.parse(await readFile(manifest, 'utf8')));
  const script = join(dirname(manifest), bin['jini-driver']);
  const cli = async (...args: string[]) => {
    const { stdout } = await run(process.execPath, [script, ...args], { timeout: 35_000,
      env: { PATH: process.env.PATH, JINI_DRIVER_DIR: directory, JINI_DRIVER_RUN_ID: runId } });
    return JSON.parse(stdout) as unknown;
  };
  const read = async (...args: string[]) => {
    for (;;) {
      const value = await cli(...args);
      if (!z.object({ pending: z.literal(true) }).safeParse(value).success) return step.parse(value);
    }
  };
  const accepted = z.object({ accepted: z.literal(true) });
  return {
    next: () => read('next'),
    result: (from: { step: string }) => read('result', from.step),
    async tool(from: { step: string }, name: string, input: unknown) { accepted.parse(await cli('tool', from.step, name, JSON.stringify(input))); },
    async reply(from: { step: string }, text: string) { accepted.parse(await cli('reply', from.step, text)); },
  };
}

/** Read a chat stream in the background so a test can act while the reply is still open. */
export function chatStream(response: Response) {
  assert.equal(response.status, 200);
  let wire = '';
  let done = false;
  let waiting: (() => void)[] = [];
  const wake = () => { for (const resume of waiting.splice(0)) resume(); };
  const ended = (async () => {
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    for (let frame = await reader.read(); !frame.done; frame = await reader.read()) { wire += decoder.decode(frame.value, { stream: true }); wake(); }
    return wire;
  })().finally(() => { done = true; wake(); });
  return {
    ended,
    async until(pattern: RegExp) {
      for (;;) {
        const match = pattern.exec(wire);
        if (match) return match;
        assert.ok(!done, 'The stream ended without ' + String(pattern) + ': ' + wire);
        await new Promise<void>(resume => { waiting.push(resume); });
      }
    },
  };
}
