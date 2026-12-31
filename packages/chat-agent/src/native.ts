import { randomUUID } from 'node:crypto';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { agentSupportsSubagents, resolveAgentExecutable, resolveMultipleAgents } from '@jini-ai/agent-runtime';
import { selectCatalogLaunchModel, type CatalogLaunchSelection } from '@jini-ai/agent-runtime/model-discovery';
import type { AiTraceSink } from '@jini-ai/core/contracts/ai-trace';
import { isTerminalRunState, resolveAlwaysOn, resolveRunEnv } from '@jini-ai/daemon';
import { extractSessionRefFromEndEvent } from '@jini-ai/daemon/session-coordination';
import { selectRunHistoryPrompt } from '@jini-ai/daemon/run-start-decisions';
import { CliFailure, Refusal, SessionLost, type ChatEvent, type ConfirmCliAction, type WorkerTurn } from '@sanaa/contracts';
import { explainCliFailure, type CliRecord, type CliReport } from './cli-failure.js';
import { opencodeConfiguredEnv } from './environment.js';
import { ModelUnavailable } from './errors.js';
import { externalDriver } from './external-driver.js';
import { cliAuthFailure, cliSessionLost, cliSignInMessage, cliUsageLimit, createNativeEvents } from './native-events.js';
import type { NativeExecutor, NativeExecutors } from './native-executor.js';
import { imagePaths, withChatContext } from './chat-context.js';
import { withPageContext } from './page-context.js';
import { chatToolOptions, models, threadDirectory } from './profile.js';
import { cliText, incidentDetail } from './redaction.js';
import { traceTurn } from './trace.js';

const studioOnly = 'Use only the Studio MCP tools. If a tool is missing, explain the limitation.';
const withPersonal = 'Use the Studio MCP tools for all Studio work. Your own MCP servers and skills are also available.';
const withFullAccess = 'Use the Studio MCP tools to change anything in Studio. Your own CLI tools are available for everything else.';
const guidance = [
  'You are the Sanaa Studio creative assistant.',
  'Start by reading the current page context. For design, typography or brand work, read the active brand if present.',
  'Batch multiple layer edits at the current revision so the whole change is one undo step.',
  'Use in-app tools for all Studio changes. If a tool requests approval, wait for the tool result before reporting the action as done.',
].join(' ');

type NativeTurn = {
  turn: WorkerTurn & { provider: keyof typeof models | typeof externalDriver }; env: NodeJS.ProcessEnv; state: string;
  signal: AbortSignal; emit(event: ChatEvent): void; spawned(): void; commandGuidance: string; trace?: AiTraceSink;
  /** Asks the owner on a chat card, for a CLI action that needs their answer. */
  confirm?: ConfirmCliAction;
  executors: NativeExecutors;
  /** `env` already holds the owner's whole login shell, which the CLI is to receive. */
  loginShell?: boolean;
};
// Studio serves one local owner, so the conversation id alone tells live chats apart.
const liveChatOwner = { workspaceId: 'studio', principalId: 'owner', label: 'Sanaa Studio' } as const;

export async function runNative(required: NativeTurn) {
  const { turn, signal } = required;
  const recorder = traceTurn({ sink: required.trace, runId: turn.id, provider: turn.provider,
    input: turn.message, secrets: [turn.token], traceId: turn.trace?.traceId });
  try {
    const result = await executeNative(required, recorder);
    recorder.finish('succeeded');
    return result;
  } catch (error) {
    recorder.finish(signal.aborted ? 'cancelled' : 'failed', {
      message: error instanceof Refusal ? error.message : incidentDetail(error, required.env),
      code: error instanceof ModelUnavailable ? error.traceCode : error instanceof Refusal ? error.code : undefined,
    });
    throw error;
  }
}

/** The chosen folder, or Studio's own thread folder. A folder that has gone is refused, never silently replaced. */
async function turnDirectory(state: string, chosen: string | undefined) {
  if (!chosen) {
    const own = join(state, threadDirectory);
    await mkdir(own, { recursive: true, mode: 0o700 });
    return own;
  }
  const found = await stat(chosen).catch(() => undefined);
  if (!found?.isDirectory()) throw new Refusal('unavailable', 'The chat folder no longer exists. Choose another folder.');
  return chosen;
}

async function executeNative(required: NativeTurn, recorder: ReturnType<typeof traceTurn>) {
  const { turn, state, env, signal } = required;
  const cwd = await turnDirectory(state, turn.workingDirectory).catch(error => {
    throw preparationFailure(required, error, 'Studio could not prepare the chat folder. Check that it is writable.');
  });
  const service = await required.executors.get({ env, endpoint: turn.endpoint }).catch(error => {
    throw preparationFailure(required, error, 'Studio could not initialize the assistant runtime.');
  });
  // A fresh run id per attempt: the shared lifecycle keeps finished runs, and a stale-session retry reuses the turn id.
  // The external driver finds its run by the chat's run ID; it has no session, so it is never retried.
  const runId = turn.provider === externalDriver ? turn.id : randomUUID();
  const context = { runId, endpoint: turn.endpoint, token: turn.token, signal, spawned: required.spawned, confirm: required.confirm };
  // The executor counts this turn from `get` on, so it is released however the turn ends.
  try {
    return await service.bind(context, () => serveTurn({ required, recorder, service, cwd, runId }));
  } finally {
    service.release();
    await finishUndispatched({ lifecycle: service.lifecycle, runId, cancelled: signal.aborted });
  }
}

function preparationFailure({ env, turn, signal }: NativeTurn, error: unknown, message: string) {
  if (signal.aborted || error instanceof Refusal) return error;
  // Setup errors can include local paths and credentials. Only the failed step is public.
  const detail = error instanceof Error ? cliText(error.message, env, [turn.token]).slice(0, 500) : '';
  return new CliFailure(message, detail || 'Assistant setup gave no diagnostic detail.');
}

async function serveTurn({ required, recorder, service, cwd, runId }: {
  required: NativeTurn; recorder: ReturnType<typeof traceTurn>; service: NativeExecutor; cwd: string; runId: string;
}) {
  const { turn, env, signal, emit } = required;
  const { lifecycle, native } = service;
  const events = createNativeEvents({ emit, token: turn.token, provider: turn.provider });
  let stream: Awaited<ReturnType<typeof observeNative>> | undefined;
  const cancel = () => { void lifecycle.cancel({ runId, reason: 'Studio stopped the reply' }).catch(() => undefined); };
  try {
    await lifecycle.start({ contextRef: runId }, { runId, agentId: turn.provider });
    stream = await observeNative({ lifecycle, runId, events, recorder });
    signal.addEventListener('abort', cancel, { once: true });
    signal.throwIfAborted();
    await launch({ ...required, cwd, service, recorder, runId });
    const terminal = await lifecycle.waitForTerminal({ runId });
    signal.throwIfAborted();
    const exit = stream.exit();
    events.finish({ state: terminal.state, ...exit, sessionLost: Boolean(turn.session) && exit.sessionLost });
    const def = native.getAgentDef({ id: turn.provider });
    return { session: def?.resumesSessionViaCli ? stream.session() : undefined };
  } catch (error) {
    throw signal.aborted ? error : explainCliFailure(error, stream?.evidence() ?? {}, { env, token: turn.token });
  } finally {
    signal.removeEventListener('abort', cancel);
    stream?.unsubscribe();
  }
}

// The executor finishes every run it was given. A run that failed before dispatch must not stay open in the shared log.
async function finishUndispatched({ lifecycle, runId, cancelled }: { lifecycle: NativeExecutor['lifecycle']; runId: string; cancelled: boolean }) {
  const status = await lifecycle.get({ runId }).catch(() => undefined);
  if (!status || isTerminalRunState(status)) return;
  await lifecycle.finish({ runId, status: cancelled ? 'cancelled' : 'failed', code: null, signal: null, resumable: false })
    .catch(() => undefined);
}

async function observeNative({ lifecycle, runId, events, recorder }: {
  lifecycle: NativeExecutor['lifecycle']; runId: string;
  events: ReturnType<typeof createNativeEvents>; recorder: ReturnType<typeof traceTurn>;
}) {
  let session: string | undefined;
  let exit: { code: number | null; signal?: string | null; reason?: string | null } | undefined;
  let sessionLost = false;
  let stderr = '';
  let failure: CliRecord | undefined;
  let report: CliReport | undefined;
  let stderrAfterReport = '';
  const subscription = await lifecycle.stream({ runId, onEvent: event => {
    switch (event.kind) {
      case 'end':
        session = extractSessionRefFromEndEvent({ event });
        exit = event.payload;
        failure = endFailure(event.payload, failure);
        break;
      case 'agent':
        events.observe(event.payload);
        recorder.observe(event.payload);
        break;
      case 'error': {
        failure = event.payload.failure ?? failure;
        report = errorReport(event.payload);
        stderrAfterReport = '';
        sessionLost ||= cliSessionLost(event.payload.message);
        break;
      }
      case 'stderr':
        stderr = (stderr + event.payload.chunk).slice(-8192);
        stderrAfterReport = (stderrAfterReport + event.payload.chunk).slice(-8192);
        break;
    }
  } });
  const latest = () => causeReport(latestReport(report, stderrAfterReport), stderr);
  return { session: () => session, evidence: () => ({ failure, stderr, report: latest() }), exit: () => ({ ...exit, authFailed: authReport(latest()),
    sessionLost: sessionLost || cliSessionLost(stderr) }),
    unsubscribe: () => { if (subscription.kind === 'ok') subscription.unsubscribe(); } };
}

function errorReport({ message, error, failure }: { message: string; error?: CliReport; failure?: CliRecord }): CliReport {
  const texts = [message, error?.message, failure?.vendorMessage, failure?.stderrTail];
  return texts.map(text => latestReport(undefined, text ?? '')).find(item => item !== undefined)
    ?? { message, code: error?.code };
}

function latestReport(report: CliReport | undefined, stderr: string): CliReport | undefined {
  // Keep the continuation for reset times. Only the latest classified line decides the cause.
  const lines = stderr.split(/\r?\n/);
  const index = lines.findLastIndex(line => cliAuthFailure(line) || cliUsageLimit(line));
  if (index < 0) return report && cliUsageLimit(report.message, report.code)
    ? { ...report, message: report.message + '\n' + stderr } : report;
  const line = lines[index]!;
  if (cliAuthFailure(line)) return { message: line, code: 'AUTH_REQUIRED' };
  return { message: lines.slice(index).join('\n'), code: 'RATE_LIMITED' };
}

/**
 * A live CLI that dies says why on stderr, and Jini's own report of its death comes after and names no cause. Such a
 * report gives way to the cause the CLI printed.
 */
function causeReport(report: CliReport | undefined, stderr: string) {
  if (authReport(report) || (report && cliUsageLimit(report.message, report.code))) return report;
  return latestReport(undefined, stderr) ?? report;
}

function authReport(report?: CliReport) {
  return !!report && report.code !== 'RATE_LIMITED' && report.code !== 'usage_limit_reached' && cliAuthFailure(report.message, report.code);
}

// A cancelled run reports no failure, even when an earlier error event carried one.
function endFailure({ status, failure }: { status?: string; failure?: CliRecord }, earlier?: CliRecord) {
  return status === 'canceled' ? undefined : failure ?? earlier;
}

async function launch(required: NativeTurn & { cwd: string; service: NativeExecutor; recorder: ReturnType<typeof traceTurn>; runId: string }) {
  const { cwd, env, turn, signal, service: { native, agentRuntime, executor, approvals } } = required;
  const message = withChatContext(withPageContext(turn.message, turn.page), turn);
  const coldStartContext = turn.history ? 'Previous Studio conversation (context only):\n' + turn.history + '\n\nCurrent user message:\n' + message : undefined;
  const prompt = selectRunHistoryPrompt({ prompt: message, coldStartContext, resumeSessionId: turn.session, carriesOwnMemory: true });
  const personal = turn.personal === true;
  const { fullAccess, guidance: delegate } = turnDelegation(turn, native);
  const systemPromptOverlay = promptOverlay(turn, required.commandGuidance, delegate);
  // The external driver starts no CLI, so it has no model, launch environment, live chat or native-tool policy.
  const options: Partial<Awaited<ReturnType<typeof cliOptions>>> = turn.provider === externalDriver ? {}
    : await cliOptions({ turn: { ...turn, fullAccess }, provider: turn.provider, native, agentRuntime, cwd, env, personal, loginShell: required.loginShell });
  required.recorder.start(options.model ?? turn.provider);
  // A live process has nothing to spawn: time this turn from dispatch. A fresh spawn restarts the clock.
  required.spawned();
  // A turn that starts a fresh session must not reach a live process that still holds an older conversation, model or
  // folder. Studio drops those sessions, so this closes the matching process too.
  if (!turn.session && turn.conversationId && native.getAgentDef({ id: turn.provider })?.resumesSessionViaCli) {
    await executor.closeLiveChats?.({ chatId: turn.conversationId });
  }
  const cards = approvalPorts({ turn, approvals, fullAccess: options.cliParity });
  await executor.run({ runId: required.runId, agentId: turn.provider, prompt, cwd }, { ...options, approvals: cards, systemPromptOverlay }).catch(error => {
    signal.throwIfAborted();
    // The CLI may print credentials, local paths or prompt fragments in launch diagnostics.
    const lost = turn.session && error instanceof Error && cliSessionLost(error.message);
    if (lost) throw new SessionLost(launchMessage(error));
    // The cause reaches only the host's record, redacted; see explainCliFailure.
    throw Object.assign(new Refusal('unavailable', launchMessage(error, turn.model)), { cause: error });
  });
}

/** Restricted native chats can still use the owner's MCP servers when personal settings are on. */
function approvalPorts({ turn, approvals, fullAccess }: {
  turn: NativeTurn['turn']; approvals: NativeExecutor['approvals']; fullAccess?: boolean;
}) {
  if (fullAccess) return approvals;
  if (turn.personal && turn.provider !== externalDriver) return { personalToolApproval: approvals.personalToolApproval };
}

function turnDelegation(turn: WorkerTurn, native: NativeExecutor['native']) {
  const supportsSubagents = agentSupportsSubagents({ agentId: turn.provider }, { getDef: input => native.getAgentDef(input) ?? null });
  const { subagents, guidance: delegate } = resolveMultipleAgents({ on: turn.fullAccess?.subagents === true, supportsSubagents });
  return { fullAccess: turn.fullAccess && { ...turn.fullAccess, subagents }, guidance: delegate };
}

function promptOverlay(turn: WorkerTurn, commandGuidance: string, delegation: string) {
  const locked = turn.personal === true ? withPersonal : studioOnly;
  return [guidance, turn.fullAccess ? withFullAccess : locked, commandGuidance, delegation].filter(Boolean).join(' ');
}

async function cliOptions({ turn, provider, native, agentRuntime, cwd, env, personal, loginShell }: {
  turn: WorkerTurn; provider: keyof typeof models; native: NativeExecutor['native']; agentRuntime: NativeExecutor['agentRuntime'];
  cwd: string; env: NodeJS.ProcessEnv; personal: boolean; loginShell?: boolean;
}) {
  const policy = chatToolOptions(provider, { personal, fullAccess: turn.fullAccess });
  const locked = !turn.fullAccess;
  const model = await launchModel({ native, agentRuntime, provider, cwd, env, policy, locked, personal, pick: turn.model });
  const alwaysOn = resolveAlwaysOn({ hostAllow: true, person: turn.alwaysOn }).value;
  // OpenCode gets Studio's tools through its environment, which Jini's live session cannot open. Jini refuses a
  // full-access live turn there instead of running it once, so ask for one run: it carries the delete approval hook.
  const chatId = provider === 'opencode' ? undefined : turn.conversationId;
  // Keep the identity when off so Jini can retire the previous live process.
  return {
    ...(chatId ? { liveChat: { ...liveChatOwner, chatId, alwaysOn } } : {}),
    // Studio's launch values win over the same names in the owner's shell.
    model, reasoning: turn.reasoning, env: { ...(loginShell ? env : {}), ...chatRunEnvironment(provider, env, personal) },
    ...imagePaths(native.getAgentDef({ id: provider }), turn.attachments),
    ...policy, resumeSessionId: turn.session,
  };
}

export function chatRunEnvironment(provider: keyof typeof models, env: NodeJS.ProcessEnv, personal: boolean) {
  // Start with Jini's allowlist. Load the Studio bridge eagerly without Claude's native ToolSearch.
  // The owner's claude.ai connectors are part of their personal setup.
  const base = resolveRunEnv({ input: {}, hostEnv: env });
  if (provider === 'claude') return { ...base, ENABLE_TOOL_SEARCH: 'false', ...(personal ? {} : { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' }) };
  return provider === 'opencode' ? { ...base, ...opencodeConfiguredEnv(env) } : base;
}

// The owner's own pick launches as written, whichever CLI it is for.
// Without one, the pin is a preference for Claude and Codex: installed CLIs advertise different model lists, so launch the pin
// only when the CLI lists it, and otherwise the first concrete model the CLI reports. Discovery failures keep the pin.
// An alias pin such as `sonnet` counts as listed: it is a CLI row of its own, never a concrete one.
// OpenCode's pin never falls back to another model: unpicked, an unlisted or undiscovered pin is refused.
async function launchModel(required: {
  native: NativeExecutor['native']; agentRuntime: NativeExecutor['agentRuntime'];
  provider: keyof typeof models; cwd: string; env: NodeJS.ProcessEnv; policy: ReturnType<typeof chatToolOptions>;
  locked: boolean; personal: boolean; pick?: string;
}) {
  const { native, agentRuntime, provider, policy, locked, personal, pick } = required;
  const preferred: string = pick ?? models[provider];
  const def = native.getAgentDef({ id: provider });
  if (!def) throw new Refusal('unavailable', 'Studio could not find the selected CLI.');
  // Check before model discovery too. Never resolve an ASK by granting more than the settings say. A locked chat
  // loads personal MCP only when the owner's Use personal settings switch is on. Every chat needs Studio's MCP tools.
  const plan = agentRuntime.launch.planRun({ def, policy });
  if (plan.verdict !== 'RUN' || (locked && plan.loadsOwn && !personal) || !plan.bridged) {
    throw new Refusal('unavailable', refusedLaunch(def.name, locked));
  }
  if (pick) return pick;
  return discoveredModel({ ...required, def, preferred });
}

function refusedLaunch(cli: string, locked: boolean) {
  return cli + (locked ? ' cannot be restricted to Studio MCP tools. Choose another provider.'
    : ' cannot switch single abilities off. In Chat settings, turn every Agent permissions switch on, or choose another provider.');
}

async function discoveredModel({ agentRuntime, provider, cwd, env, policy, def, preferred }: {
  agentRuntime: NativeExecutor['agentRuntime']; provider: keyof typeof models; cwd: string; env: NodeJS.ProcessEnv;
  policy: ReturnType<typeof chatToolOptions>; preferred: string;
  def: NonNullable<ReturnType<NativeExecutor['native']['getAgentDef']>>;
}) {
  try {
    const executable = resolveAgentExecutable({ def }, { env, configuredEnv: opencodeConfiguredEnv(env) }) ?? def.bin;
    const { model } = await agentRuntime.models.resolveForLaunch({ def, context: {
      executable, cwd, env, model: preferred, settingSources: policy.settingSources, settings: policy.settings,
    } }, { catalogSelection: catalogSelection(provider) });
    return model;
  } catch {
    // Claude and Codex keep their pin when discovery fails; OpenCode refuses instead of launching another model.
    if (provider === 'opencode') throw modelUnavailable();
    return preferred;
  }
}

function catalogSelection(provider: keyof typeof models): CatalogLaunchSelection {
  return provider === 'opencode' ? 'require-listed' : 'prefer-listed';
}

export function pinnedModel(provider: keyof typeof models, preferred: string, rows: readonly { id: string; identityKind?: string }[]) {
  try {
    return selectCatalogLaunchModel({ preferred, models: rows }, { catalogSelection: catalogSelection(provider) });
  } catch {
    throw modelUnavailable();
  }
}

// One fixed sentence, so Studio can translate the refusal. It names the opencode pin in `models`.
function modelUnavailable() {
  return new ModelUnavailable('OpenCode cannot launch ' + models.opencode + '. Check that the CLI lists this model.');
}

const noDeleteCard = 'This CLI cannot show the delete approval card. Update the CLI and try again.';
const pickRefused = 'The chosen model is not available for this CLI. Choose another model.';

function launchMessage(error: unknown, pick?: string) {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  if (error instanceof Error && cliAuthFailure(error.message, code)) return cliSignInMessage;
  if (error instanceof Error && error.message.includes('DELETE_APPROVAL_UNAVAILABLE')) return noDeleteCard;
  return code === 'AGENT_MODEL_UNRESOLVED' ? (pick ? pickRefused : 'The pinned model is not available for this CLI.')
    : 'Studio could not start the CLI with its MCP tools.';
}

/** The pin when the CLI lists it as any row (alias or concrete), else the CLI's first concrete model. */
export function pickModel(preferred: string, rows: readonly { id: string; identityKind?: string }[]) {
  return selectCatalogLaunchModel({ preferred, models: rows });
}
