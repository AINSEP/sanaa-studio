import { dirname, join } from 'node:path';
import { z } from 'zod';
import { Refusal, refusalCode } from '@sanaa/contracts';
import { CraftFailure, failureChars } from '@sanaa/craft/job';
import { engineJson } from '@sanaa/craft/output';
import type { ProgramInput, ProgramRequest } from '../process.js';
import { confine, type Confinement } from './confined.js';

export type HeadlessFolders = { input: string; output: string; home: string };
export type HeadlessProtocol = {
  label: string; serverName: string;
  args(folders: HeadlessFolders): readonly string[];
  messages: ProgramRequest['messages'];
  catalog: { name: string; arguments: object };
};
/** One more program a job may start: the sandbox allows that exact file, and `variable` names it to the engine. */
export type JobHelper = { program: string; variable: string };
type Setup = {
  command: string; folders: HeadlessFolders; signal: AbortSignal; confinement: Confinement;
  protocol: HeadlessProtocol; client?: string; readOnly?: boolean; helper?: JobHelper;
  /** How many commands the job runs: each may take as long as a request. */
  commands?: number;
  observeRequest?(id: number): void;
  observeReply?(line: string): void;
  verifyVersion?(version: string): void;
};
export type HeadlessCall = { (method: string, params: object, label: string): Promise<unknown>; notify(method: string): void };

/** Whole-job and per-request timeouts, stdout bounds, the longest engine message passed on, and the wait for a clean exit. */
const limits = { jobMs: 180_000, requestMs: 60_000, stdout: 8 * 1024 * 1024, lineChars: 2 * 1024 * 1024, messageChars: failureChars, closeMs: 1500 };
/** The time a job is allowed grows with what it was asked to do. */
export const jobTime = (commands = 0) => Math.min(limits.jobMs + commands * limits.requestMs, 2 ** 31 - 1);
/** A reply past `lineChars`: the session is lost, and the caller can say which request caused it. */
export class LongReply extends Error {}
const protocolVersion = '2025-06-18';
const rpcMessage = z.looseObject({ id: z.unknown().optional(), method: z.string().optional(), result: z.unknown().optional(), error: z.unknown().optional() });
type RpcMessage = z.output<typeof rpcMessage>;
const rpcError = z.looseObject({ code: z.number(), message: z.string(), data: z.unknown().optional() });
const typedFailure = z.object({ code: refusalCode, message: z.string(), status: z.number().int().min(400).max(599) });
/** JSON-RPC's code for invalid method parameters: the engine refusing the request, not a broken session. */
const invalidParams = -32602;
const toolResult = z.looseObject({ content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })), isError: z.boolean().optional(), structuredContent: z.unknown().optional() });
const serverInfo = z.looseObject({ serverInfo: z.looseObject({ name: z.string(), version: z.string() }) });

/** Call one MCP tool and return its text; a tool error is the engine refusing the request, passed on with its own message. */
export async function callTool(call: HeadlessCall, input: { name: string; arguments: object; label: string }, protocol: HeadlessProtocol) {
  const { label, ...params } = input;
  const parsed = toolResult.safeParse(await call('tools/call', params, label));
  if (!parsed.success) throw new Error(protocol.label + ' answered ' + params.name + ' without tool content.');
  const text = parsed.data.content.find(item => item.type === 'text')?.text ?? '';
  if (parsed.data.isError) {
    throw reportedFailure(parsed.data.structuredContent) ?? new Refusal('invalid_input', label + ': ' + engineMessage(text, protocol.label));
  }
  return text;
}

function engineMessage(text: string, label: string) {
  let message = text;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && 'error' in value && typeof value.error === 'string') message = value.error;
  } catch { /* Plain text is passed on as it is. */ }
  return trimMessage(message, label);
}

function trimMessage(message: string, label: string) {
  const trimmed = message.trim() || label + ' refused it.';
  return trimmed.length > limits.messageChars ? trimmed.slice(0, limits.messageChars) + '…' : trimmed;
}

/**
 * Every folder a program may look up for its home, settings, caches or temporary files, inside the job's `home/`.
 * macOS lookups through getpwuid or CoreFoundation ignore these and still find the real home folder, but the sandbox
 * denies reading or writing it.
 */
export function homeEnv(home: string) {
  const tmp = join(home, 'tmp');
  return {
    HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
    TMPDIR: tmp, TEMP: tmp, TMP: tmp, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local', 'state'),
  };
}

function sessionScope({ folders, readOnly, helper }: Setup) {
  return {
    staging: dirname(folders.input), readable: [dirname(folders.input)],
    writable: readOnly ? [folders.home] : [folders.output, folders.home], programs: helper && [helper.program],
  };
}

function sessionEnv({ folders, helper }: Setup) {
  return { ...homeEnv(folders.home), ...helper && { [helper.variable]: helper.program } };
}

/**
 * Launch headless MCP through `confine` (the sandbox, the memory watch and the disk budget over `out/` and `home/`, on
 * top of runProgram's hardening) while `body` runs over it, then close stdin and give the program `closeMs` to exit
 * before its group is killed.
 */
export async function runSession<T>(setup: Setup, body: (call: HeadlessCall, version: string) => Promise<T>): Promise<T> {
  const { folders, signal, confinement, protocol } = setup;
  const stop = new AbortController();
  const done = new Error(protocol.label + ' session finished.');
  let stdin: ProgramInput | undefined;
  const send = (message: { id?: unknown; method?: string }) => {
    if (!stdin) return;
    stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
    // Only caller requests have both fields. Control replies and notifications are unsolicited audit traffic.
    if (message.method && typeof message.id === 'number') setup.observeRequest?.(message.id);
  };
  const channel = createChannel({ label: protocol.label, broken: error => stop.abort(error), send, observeReply: setup.observeReply });
  const run = await confine({
    command: setup.command, args: protocol.args(folders), label: protocol.label,
  }, sessionScope(setup), confinement);
  // `run` launches synchronously, so stdin is set before `body` sends its first request.
  const program = run({
    signal: AbortSignal.any([signal, stop.signal]), timeout: jobTime(setup.commands), label: protocol.label, maxStdout: limits.stdout,
    refuses: () => false, cwd: folders.home, env: sessionEnv(setup),
    output: channel.push, input: writer => { stdin = writer; },
    messages: protocol.messages,
  });
  const ended = program.then(() => channel.fail(new Error(protocol.label + ' closed its session before answering.')), (error: unknown) => channel.fail(error));
  let value: T;
  try {
    const call = (method: string, params: object, label: string) => channel.call({ method, params, label });
    const channelCall = Object.assign(call, { notify: (method: string) => send({ method }) });
    const version = await initialize(channelCall, setup);
    value = await body(channelCall, version);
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
  return value;
}

async function initialize(call: HeadlessCall, { protocol, client = 'sanaa', verifyVersion }: Setup) {
  const parsed = serverInfo.safeParse(await call('initialize', {
    protocolVersion, capabilities: {}, clientInfo: { name: client, version: '1' },
  }, 'Start'));
  if (!parsed.success || parsed.data.serverInfo.name !== protocol.serverName) {
    throw new Error(protocol.label + ' headless mode did not identify itself.');
  }
  verifyVersion?.(parsed.data.serverInfo.version);
  call.notify('notifications/initialized');
  return parsed.data.serverInfo.version;
}

type Waiter = { label: string; resolve(value: unknown): void; reject(error: unknown): void };

/**
 * Newline-delimited JSON-RPC over the program's pipes: requests get increasing IDs and replies are matched by ID. A line
 * is measured before it is parsed, and a line that is too long breaks the session. Notifications from the engine are
 * ignored; its own requests are answered (`ping` with an empty result, anything else with "method not found"), so
 * neither side waits on the other.
 */
function createChannel({ broken, send, observeReply, label: engine }: { label: string; broken(error: unknown): void; send(message: object): void; observeReply?(line: string): void }) {
  const pending = new Map<number, Waiter>();
  let [buffer, next, failure] = ['', 0, undefined as unknown];
  const fail = (error: unknown) => {
    failure ??= error;
    buffer = '';
    for (const waiter of pending.values()) waiter.reject(failure);
    pending.clear();
  };
  const breaks = (error: unknown) => { fail(error); broken(error); };
  const overflow = () => breaks(new LongReply(engine + ' sent a line longer than ' + limits.lineChars + ' characters.'));
  const reply = (message: RpcMessage, line: string) => {
    const waiter = typeof message.id === 'number' ? pending.get(message.id) : undefined;
    if (!waiter) return breaks(new Error(engine + ' answered a request Sanaa did not send.'));
    observeReply?.(line);
    pending.delete(message.id as number);
    return message.error != null ? waiter.reject(errorOf(message.error, waiter.label, engine)) : waiter.resolve(message.result);
  };
  const receive = (line: string) => {
    const message = rpcMessage.safeParse(parseLine(line));
    if (!message.success) return breaks(new Error(engine + ' sent a line that is not JSON-RPC.'));
    const { id, method } = message.data;
    if (method === undefined) return reply(message.data, line);
    return id === undefined ? undefined : send(answer(id, method));
  };
  return {
    fail,
    push(chunk: string) {
      if (failure !== undefined) return;
      buffer += chunk;
      for (let end = buffer.indexOf('\n'); end >= 0 && failure === undefined; end = buffer.indexOf('\n')) {
        if (end > limits.lineChars) return overflow();
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        if (line.trim()) receive(line);
      }
      if (buffer.length > limits.lineChars) overflow();
    },
    call({ method, params, label }: { method: string; params: object; label: string }) {
      if (failure !== undefined) return Promise.reject(failure);
      const id = ++next;
      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => breaks(new Refusal('unavailable', label + ' took too long in ' + engine + '.')), limits.requestMs);
        const settle = <T>(action: (value: T) => void) => (value: T) => { clearTimeout(timer); action(value); };
        pending.set(id, { label, resolve: settle(resolve), reject: settle(reject) });
        send({ id, method, params });
      });
    },
  };
}

/** the engine's own request: `ping` gets an empty result, anything else "method not found". */
function answer(id: unknown, method: string) {
  return method === 'ping' ? { id, result: {} } : { id, error: { code: -32601, message: 'Method not found' } };
}

/** A JSON-RPC error: invalid parameters are the engine refusing the request; anything else is an incident with its code. */
function errorOf(error: unknown, label: string, engine: string) {
  const parsed = rpcError.safeParse(error);
  if (!parsed.success) return new Error(engine + ' returned a malformed JSON-RPC error.');
  const typed = reportedFailure(parsed.data.data);
  if (typed) return typed;
  const message = trimMessage(parsed.data.message, engine);
  if (parsed.data.code === invalidParams) return new Refusal('invalid_input', label + ': ' + message);
  return new Error(engine + ' returned JSON-RPC error ' + parsed.data.code + ': ' + message);
}

function reportedFailure(value: unknown) {
  const parsed = typedFailure.safeParse(value);
  return parsed.success ? new CraftFailure(parsed.data.code, parsed.data.message, parsed.data.status) : undefined;
}

function parseLine(line: string): unknown {
  try { return JSON.parse(line); }
  catch { return undefined; }
}

/** Read the engine's catalog from its own descriptor using the same confined transport as a job. */
export function readCatalog(setup: Setup) {
  const { protocol } = setup;
  return runSession(setup, async (call, version) => ({
    version,
    commands: engineJson(await callTool(call, { ...protocol.catalog, label: 'List commands' }, protocol)),
  }));
}
