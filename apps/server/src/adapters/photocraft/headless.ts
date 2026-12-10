import { mkdir, realpath, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { Refusal } from '@sanaa/contracts';
import type { ExportFormat } from '@sanaa/photocraft/contracts';
import { runProgram, type ProgramInput } from '../process.js';
import { checkOutput, extension, stageSource, type Size, type Source } from './files.js';
import { folderBytes, type GuardLimits, type MemoryWatch } from './guards.js';
import type { Sandbox } from './sandbox.js';

/** One headless job: steps the feature already checked, run on a private copy of `source`. */
export type HeadlessRequest = {
  source: Source; output: string; steps: readonly { command: string; params: Readonly<Record<string, unknown>> }[];
  format: ExportFormat; signal: AbortSignal; progress(value: number): void;
};
/** What confines a headless job: the OS sandbox, the memory watch and the job's budgets. */
export type Confinement = { sandbox: Sandbox; memory: MemoryWatch; limits: GuardLimits };
type Folders = { input: string; output: string; home: string };
type Setup = { command: string; folders: Folders; request: HeadlessRequest; confinement: Confinement };
/** Send one request and wait for its reply, or send a notification, which has none. */
type Call = { (method: string, params: object, label: string): Promise<unknown>; notify(method: string): void };

/** Whole-job and per-request timeouts, stdout bounds, the longest engine message passed on, and the wait for a clean exit. */
const limits = { jobMs: 180_000, requestMs: 60_000, stdout: 8 * 1024 * 1024, lineChars: 2 * 1024 * 1024, messageChars: 600, closeMs: 1500 };
const protocolVersion = '2025-06-18';
const rpcMessage = z.looseObject({ id: z.unknown().optional(), method: z.string().optional(), result: z.unknown().optional(), error: z.unknown().optional() });
type RpcMessage = z.output<typeof rpcMessage>;
const rpcError = z.looseObject({ code: z.number(), message: z.string() });
/** JSON-RPC's code for invalid method parameters: PhotoCraft refusing the request, not a broken session. */
const invalidParams = -32602;
const toolResult = z.looseObject({ content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })), isError: z.boolean().optional() });
const serverInfo = z.looseObject({ serverInfo: z.looseObject({ name: z.string(), version: z.string() }) });

/** The refusal for a job stopped over its memory or disk budget. */
export const budgetMessages = {
  memory: 'This edit needed more memory than Sanaa allows for one job, so PhotoCraft was stopped. Try fewer steps or a smaller image.',
  disk: 'This edit needed more disk space than Sanaa allows for one job, so PhotoCraft was stopped. Try fewer steps or a smaller image.',
};

/**
 * Run any commands through `photocraft-cli mcp --headless`, where PhotoCraft's automation guard refuses commands that
 * use ambient file paths. The program reads only `in/` (the staged source), writes only `out/`, and has `home/` as its
 * HOME, TMPDIR parent and working directory, all inside job staging. The launch runs inside `confinement.sandbox`,
 * which enforces those folders and denies the network at the OS level, and is killed when it outgrows its memory or
 * disk budget. Steps run in order, then the first document is exported flattened; stdin is closed and the process
 * group is killed if it lingers. A guard refusal, an unknown command or a rejected parameter refuses as
 * `invalid_input` with PhotoCraft's message; a crash or broken protocol is an incident. `output` holds each step's
 * text result with the job's, the engine's and the home folder's paths redacted.
 */
export async function runHeadless(command: string, request: HeadlessRequest, confinement: Confinement): Promise<Size & { output: string[] }> {
  const staging = dirname(request.output);
  const folders = { input: join(staging, 'in'), output: join(staging, 'out'), home: join(staging, 'home') };
  const source = 'source.' + extension(request.source.mime);
  const result = 'result.' + request.format;
  try {
    for (const folder of [folders.input, folders.output, join(folders.home, 'tmp')]) await mkdir(folder, { recursive: true, mode: 0o700 });
    await stageSource(request.source, join(folders.input, source));
    const redact = await redactor([[staging, '<job>'], [dirname(command), '<engine>'], [homedir(), '~']]);
    let texts: string[];
    try { texts = await session({ command, folders, request, confinement }, call => script(call, { request, source, result })); }
    catch (error) { throw confinement.sandbox.refusal(error) ?? error; }
    request.signal.throwIfAborted();
    const size = await checkOutput(join(folders.output, result), request.format);
    await rename(join(folders.output, result), request.output);
    return { ...size, output: texts.map(redact) };
  } finally {
    await Promise.all(Object.values(folders).map(folder => rm(folder, { recursive: true, force: true })));
  }
}

/** The conversation: check the engine, open the source, run each step, export document 0 as one flattened image. */
async function script(call: Call, { request, source, result }: { request: HeadlessRequest; source: string; result: string }) {
  const parsed = serverInfo.safeParse(await call('initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'sanaa', version: '1' } }, 'Start'));
  if (!parsed.success || parsed.data.serverInfo.name !== 'photocraft') throw new Error('PhotoCraft headless mode did not identify itself.');
  call.notify('notifications/initialized');
  await tool(call, { name: 'doc_open', arguments: { path: source } }, 'Opening the image');
  const total = request.steps.length + 1;
  const texts: string[] = [];
  for (const [index, step] of request.steps.entries()) {
    texts.push(await tool(call, { name: 'command_run', arguments: { id: step.command, params: step.params } }, 'Step ' + (index + 1) + ' (' + step.command + ')'));
    request.progress((index + 1) / total);
  }
  await tool(call, { name: 'doc_export', arguments: { path: result, format: request.format, index: 0 } }, 'Export');
  return texts;
}

/** Call one MCP tool and return its text; a tool error is PhotoCraft refusing the request, passed on with its own message. */
async function tool(call: Call, params: { name: string; arguments: object }, label: string) {
  const parsed = toolResult.safeParse(await call('tools/call', params, label));
  if (!parsed.success) throw new Error('PhotoCraft answered ' + params.name + ' without tool content.');
  const text = parsed.data.content.find(item => item.type === 'text')?.text ?? '';
  if (parsed.data.isError) throw new Refusal('invalid_input', label + ': ' + engineMessage(text));
  return text;
}

/**
 * Replaces each folder, as given and as its real path, with its placeholder. Longer paths go first, so the job folder
 * inside the home folder becomes `<job>`, not `~/…`.
 */
async function redactor(pairs: readonly (readonly [string, string])[]) {
  const forms = await Promise.all(pairs.map(async ([path, label]) => {
    const real = await realpath(path).catch(() => path);
    return [...new Set([path, real])].map(form => [form, label] as const);
  }));
  const ordered = forms.flat().filter(([form]) => form.length > 1).toSorted((a, b) => b[0].length - a[0].length);
  return (text: string) => ordered.reduce((value, [form, label]) => value.replaceAll(form, label), text);
}

function engineMessage(text: string) {
  let message = text;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && 'error' in value && typeof value.error === 'string') message = value.error;
  } catch { /* Plain text is passed on as it is. */ }
  return trimMessage(message);
}

function trimMessage(message: string) {
  const trimmed = message.trim() || 'PhotoCraft refused it.';
  return trimmed.length > limits.messageChars ? trimmed.slice(0, limits.messageChars) + '…' : trimmed;
}

/**
 * Every folder a program may look up for its home, settings, caches or temporary files, inside the job's `home/`.
 * macOS lookups through getpwuid or CoreFoundation ignore these and still find the real home folder, but the sandbox
 * denies reading or writing it.
 */
function homeEnv(home: string) {
  const tmp = join(home, 'tmp');
  return {
    HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
    TMPDIR: tmp, TEMP: tmp, TMP: tmp, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local', 'state'),
  };
}

/**
 * Launch headless MCP inside the sandbox with runProgram's hardening (argument array, no shell, empty PATH, own process
 * group, SIGTERM then SIGKILL), watch it against the job's budgets while `body` runs over it, then close stdin and give
 * the program `closeMs` to exit before its group is killed.
 */
async function session<T>(setup: Setup, body: (call: Call) => Promise<T>): Promise<T> {
  const { folders, request, confinement } = setup;
  const stop = new AbortController();
  const watching = new AbortController();
  const done = new Error('PhotoCraft session finished.');
  let stdin: ProgramInput | undefined;
  const send = (message: object) => stdin?.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  const channel = createChannel({ broken: error => stop.abort(error), send });
  const launch = await confinement.sandbox.wrap({
    command: setup.command, args: ['mcp', '--headless', '--no-gpu', '--automation-read-root', folders.input, '--automation-write-root', folders.output],
  }, { readable: [dirname(folders.input)], writable: [folders.output, folders.home] });
  const program = runProgram({
    ...launch, signal: AbortSignal.any([request.signal, stop.signal]), timeout: limits.jobMs, label: 'PhotoCraft', maxStdout: limits.stdout,
    refuses: () => false, cwd: folders.home, env: homeEnv(folders.home),
    output: channel.push, input: writer => { stdin = writer; },
    started: pid => watch({ pid, folders, confinement, stop, signal: watching.signal }),
    messages: { timeout: 'PhotoCraft took too long to run these commands. Try fewer steps or a smaller image.', overflow: overflowMessage, refused: 'PhotoCraft stopped.' },
  });
  const ended = program.then(() => channel.fail(new Error('PhotoCraft closed its session before answering.')), (error: unknown) => channel.fail(error));
  try {
    let value: T;
    try {
      const call = (method: string, params: object, label: string) => channel.call({ method, params, label });
      value = await body(Object.assign(call, { notify: (method: string) => send({ method }) }));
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
  } finally {
    watching.abort();
  }
}

/**
 * Check the running job against its budgets until `signal` aborts: memory as the watch reports it, and every tick the
 * bytes under `out/` and `home/` (its temporary files), one walk at a time. Over either budget the whole process group
 * is killed at once, and the session stops with a refusal naming the budget it outgrew.
 */
function watch(input: { pid: number; folders: Folders; confinement: Confinement; stop: AbortController; signal: AbortSignal }) {
  const { pid, folders, confinement: { memory, limits: budget }, stop, signal } = input;
  const breach = (kind: keyof typeof budgetMessages) => {
    if (stop.signal.aborted || signal.aborted) return;
    stop.abort(new Refusal('unavailable', budgetMessages[kind]));
    try { process.kill(process.platform === 'win32' ? pid : -pid, 'SIGKILL'); }
    catch { /* The group has already exited. */ }
  };
  memory(pid, bytes => { if (bytes > budget.memoryBytes) breach('memory'); }, signal);
  let walking = false;
  const timer = setInterval(() => {
    if (walking) return;
    walking = true;
    folderBytes([folders.output, folders.home], budget.diskEntries)
      .then(bytes => { if (bytes > budget.diskBytes) breach('disk'); }, () => undefined)
      .finally(() => { walking = false; });
  }, budget.tickMs);
  signal.addEventListener('abort', () => clearInterval(timer), { once: true });
}

const overflowMessage = 'PhotoCraft printed more output than expected for these commands.';
type Waiter = { label: string; resolve(value: unknown): void; reject(error: unknown): void };

/**
 * Newline-delimited JSON-RPC over the program's pipes: requests get increasing IDs and replies are matched by ID. A line
 * is measured before it is parsed, and a line that is too long breaks the session. Notifications from PhotoCraft are
 * ignored; its own requests are answered (`ping` with an empty result, anything else with "method not found"), so
 * neither side waits on the other.
 */
function createChannel({ broken, send }: { broken(error: unknown): void; send(message: object): void }) {
  const pending = new Map<number, Waiter>();
  let [buffer, next, failure] = ['', 0, undefined as unknown];
  const fail = (error: unknown) => {
    failure ??= error;
    buffer = '';
    for (const waiter of pending.values()) waiter.reject(failure);
    pending.clear();
  };
  const breaks = (error: unknown) => { fail(error); broken(error); };
  const overflow = () => breaks(new Error('PhotoCraft sent a line longer than ' + limits.lineChars + ' characters.'));
  const reply = (message: RpcMessage) => {
    const waiter = typeof message.id === 'number' ? pending.get(message.id) : undefined;
    if (!waiter) return breaks(new Error('PhotoCraft answered a request Sanaa did not send.'));
    pending.delete(message.id as number);
    return message.error != null ? waiter.reject(errorOf(message.error, waiter.label)) : waiter.resolve(message.result);
  };
  const receive = (line: string) => {
    const message = rpcMessage.safeParse(parseLine(line));
    if (!message.success) return breaks(new Error('PhotoCraft sent a line that is not JSON-RPC.'));
    const { id, method } = message.data;
    if (method === undefined) return reply(message.data);
    return id === undefined ? undefined : send(answer(id, method));
  };
  return {
    fail,
    push(chunk: string) {
      if (failure !== undefined) return;
      buffer += chunk;
      for (let end = buffer.indexOf('\n'); end >= 0 && failure === undefined; end = buffer.indexOf('\n')) {
        if (end > limits.lineChars) return overflow();
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (line) receive(line);
      }
      if (buffer.length > limits.lineChars) overflow();
    },
    call({ method, params, label }: { method: string; params: object; label: string }) {
      if (failure !== undefined) return Promise.reject(failure);
      const id = ++next;
      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => breaks(new Refusal('unavailable', label + ' took too long in PhotoCraft.')), limits.requestMs);
        const settle = <T>(action: (value: T) => void) => (value: T) => { clearTimeout(timer); action(value); };
        pending.set(id, { label, resolve: settle(resolve), reject: settle(reject) });
        send({ id, method, params });
      });
    },
  };
}

/** PhotoCraft's own request: `ping` gets an empty result, anything else "method not found". */
function answer(id: unknown, method: string) {
  return method === 'ping' ? { id, result: {} } : { id, error: { code: -32601, message: 'Method not found' } };
}

/** A JSON-RPC error: invalid parameters are PhotoCraft refusing the request; anything else is an incident with its code. */
function errorOf(error: unknown, label: string) {
  const parsed = rpcError.safeParse(error);
  if (!parsed.success) return new Error('PhotoCraft returned a malformed JSON-RPC error.');
  const message = trimMessage(parsed.data.message);
  if (parsed.data.code === invalidParams) return new Refusal('invalid_input', label + ': ' + message);
  return new Error('PhotoCraft returned JSON-RPC error ' + parsed.data.code + ': ' + message);
}

function parseLine(line: string): unknown {
  try { return JSON.parse(line); }
  catch { return undefined; }
}
