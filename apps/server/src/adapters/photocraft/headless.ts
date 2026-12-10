import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { Refusal } from '@sanaa/contracts';
import type { ExportFormat } from '@sanaa/photocraft/contracts';
import { runProgram, type ProgramInput } from '../process.js';
import { checkOutput, extension, stageSource, type Size, type Source } from './files.js';

/** One headless job: catalog steps the feature already checked, run on a private copy of `source`. */
export type HeadlessRequest = {
  source: Source; output: string; steps: readonly { command: string; params: Readonly<Record<string, unknown>> }[];
  format: ExportFormat; version: string; signal: AbortSignal; progress(value: number): void;
};
type Folders = { input: string; output: string; home: string };
/** Send one request and wait for its reply, or send a notification, which has none. */
type Call = { (method: string, params: object, label: string): Promise<unknown>; notify(method: string): void };

/** Whole-job and per-request timeouts, stdout bounds, the longest engine message passed on, and the wait for a clean exit. */
const limits = { jobMs: 180_000, requestMs: 60_000, stdout: 8 * 1024 * 1024, lineChars: 2 * 1024 * 1024, messageChars: 600, closeMs: 1500 };
const protocolVersion = '2025-06-18';
const rpcMessage = z.looseObject({ id: z.unknown().optional(), method: z.string().optional(), result: z.unknown().optional(), error: z.unknown().optional() });
const toolResult = z.looseObject({ content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })), isError: z.boolean().optional() });
const serverInfo = z.looseObject({ serverInfo: z.looseObject({ name: z.string(), version: z.string() }) });

/**
 * Run catalog commands through `photocraft-cli mcp --headless`, where PhotoCraft's automation guard refuses commands
 * that use ambient file paths. The program reads only `in/` (the staged source), writes only `out/`, and has `home/` as
 * its HOME, TMPDIR parent and working directory, all inside job staging. Steps run in order, then the first document is
 * exported flattened; stdin is closed and the process group is killed if it lingers. A guard refusal or a rejected
 * parameter refuses as `invalid_input` with PhotoCraft's message; a crash or broken protocol is an incident.
 */
export async function runHeadless(command: string, request: HeadlessRequest): Promise<Size> {
  const staging = dirname(request.output);
  const folders = { input: join(staging, 'in'), output: join(staging, 'out'), home: join(staging, 'home') };
  const source = 'source.' + extension(request.source.mime);
  const result = 'result.' + request.format;
  try {
    for (const folder of [folders.input, folders.output, join(folders.home, 'tmp')]) await mkdir(folder, { recursive: true, mode: 0o700 });
    await stageSource(request.source, join(folders.input, source));
    await session({ command, folders, request }, call => script(call, { request, source, result }));
    request.signal.throwIfAborted();
    const size = await checkOutput(join(folders.output, result), request.format);
    await rename(join(folders.output, result), request.output);
    return size;
  } finally {
    await Promise.all(Object.values(folders).map(folder => rm(folder, { recursive: true, force: true })));
  }
}

/** The conversation: check the engine, open the source, run each step, export document 0 as one flattened image. */
async function script(call: Call, { request, source, result }: { request: HeadlessRequest; source: string; result: string }) {
  const parsed = serverInfo.safeParse(await call('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'sanaa', version: '1' } }, 'Start'));
  if (!parsed.success || parsed.data.serverInfo.name !== 'photocraft') throw new Error('PhotoCraft headless mode did not identify itself.');
  call.notify('notifications/initialized');
  if (parsed.data.serverInfo.version !== request.version) {
    throw new Refusal('unavailable', 'PhotoCraft ' + parsed.data.serverInfo.version + ' is running, but this edit was checked against ' + request.version + '.');
  }
  await tool(call, { name: 'doc_open', arguments: { path: source } }, 'Opening the image');
  const total = request.steps.length + 1;
  for (const [index, step] of request.steps.entries()) {
    await tool(call, { name: 'command_run', arguments: { id: step.command, params: step.params } }, 'Step ' + (index + 1) + ' (' + step.command + ')');
    request.progress((index + 1) / total);
  }
  await tool(call, { name: 'doc_export', arguments: { path: result, format: request.format, index: 0 } }, 'Export');
}

/** Call one MCP tool; a tool error is PhotoCraft refusing the request, passed on with its own message. */
async function tool(call: Call, params: { name: string; arguments: object }, label: string) {
  const parsed = toolResult.safeParse(await call('tools/call', params, label));
  if (!parsed.success) throw new Error('PhotoCraft answered ' + params.name + ' without tool content.');
  const text = parsed.data.content.find(item => item.type === 'text')?.text ?? '';
  if (parsed.data.isError) throw new Refusal('invalid_input', label + ': ' + engineMessage(text));
}

function engineMessage(text: string) {
  let message = text;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && 'error' in value && typeof value.error === 'string') message = value.error;
  } catch { /* Plain text is passed on as it is. */ }
  const trimmed = message.trim() || 'PhotoCraft refused it.';
  return trimmed.length > limits.messageChars ? trimmed.slice(0, limits.messageChars) + '…' : trimmed;
}

/**
 * Launch headless MCP with runProgram's hardening (argument array, no shell, empty PATH, own process group, SIGTERM then
 * SIGKILL), run `body` over it, then close stdin and give the program `closeMs` to exit before its group is killed.
 */
async function session(setup: { command: string; folders: Folders; request: HeadlessRequest }, body: (call: Call) => Promise<void>) {
  const { command, folders, request } = setup;
  const stop = new AbortController();
  const done = new Error('PhotoCraft session finished.');
  let stdin: ProgramInput | undefined;
  const channel = createChannel(error => stop.abort(error));
  const program = runProgram({
    command, args: ['mcp', '--headless', '--no-gpu', '--automation-read-root', folders.input, '--automation-write-root', folders.output],
    signal: AbortSignal.any([request.signal, stop.signal]), timeout: limits.jobMs, label: 'PhotoCraft', maxStdout: limits.stdout,
    refuses: () => false, cwd: folders.home, env: { HOME: folders.home, TMPDIR: join(folders.home, 'tmp') },
    output: channel.push, input: writer => { stdin = writer; },
    messages: { timeout: 'PhotoCraft took too long to run these commands. Try fewer steps or a smaller image.', overflow: overflowMessage, refused: 'PhotoCraft stopped.' },
  });
  const ended = program.then(() => channel.fail(new Error('PhotoCraft closed its session before answering.')), (error: unknown) => channel.fail(error));
  try {
    const call = (method: string, params: object, label: string) => channel.call({ stdin, method, params, label });
    await body(Object.assign(call, { notify: (method: string) => stdin?.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n') }));
  } catch (error) {
    stop.abort(error);
    await ended;
    throw error;
  }
  stdin?.end();
  const timer = setTimeout(() => stop.abort(done), limits.closeMs);
  try { await program; }
  catch (error) { if (error !== done) throw error; }
  finally { clearTimeout(timer); }
}

const overflowMessage = 'PhotoCraft printed more output than expected for these commands.';

/** Newline-delimited JSON-RPC over the program's pipes: requests get increasing IDs and replies are matched by ID. */
function createChannel(broken: (error: unknown) => void) {
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: unknown): void }>();
  let buffer = '';
  let next = 0;
  let failure: unknown;
  const fail = (error: unknown) => {
    failure ??= error;
    for (const waiter of pending.values()) waiter.reject(failure);
    pending.clear();
  };
  const breaks = (error: unknown) => { fail(error); broken(error); };
  const receive = (line: string) => {
    const message = rpcMessage.safeParse(parseLine(line));
    if (!message.success) return breaks(new Error('PhotoCraft sent a line that is not JSON-RPC.'));
    if (message.data.method !== undefined) return undefined;
    const waiter = typeof message.data.id === 'number' ? pending.get(message.data.id) : undefined;
    if (!waiter) return breaks(new Error('PhotoCraft answered a request Sanaa did not send.'));
    pending.delete(message.data.id as number);
    if (message.data.error !== undefined) waiter.reject(new Error('PhotoCraft returned a JSON-RPC error.'));
    else waiter.resolve(message.data.result);
    return undefined;
  };
  return {
    fail,
    push(chunk: string) {
      buffer += chunk;
      for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (line) receive(line);
      }
      if (buffer.length > limits.lineChars) breaks(new Refusal('invalid_input', overflowMessage));
    },
    call({ stdin, method, params, label }: { stdin?: ProgramInput; method: string; params: object; label: string }) {
      if (failure !== undefined) return Promise.reject(failure);
      const id = ++next;
      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => breaks(new Refusal('unavailable', label + ' took too long in PhotoCraft.')), limits.requestMs);
        const settle = <T>(action: (value: T) => void) => (value: T) => { clearTimeout(timer); action(value); };
        pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
        stdin?.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    },
  };
}

function parseLine(line: string): unknown {
  try { return JSON.parse(line); }
  catch { return undefined; }
}
