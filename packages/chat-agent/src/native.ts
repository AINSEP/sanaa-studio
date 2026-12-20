import { spawnAgentProcess } from './process.js';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createAgentRuntimeBindings, createNativeAgentRuntime, getRuntimeModelDiscoveryDeps, resolveAgentExecutable } from '@jini-ai/agent-runtime';
import { resolveModelForLaunch, selectCatalogLaunchModel, type CatalogLaunchSelection } from '@jini-ai/agent-runtime/model-discovery';
import type { ModelDiscoveryDeps } from '@jini-ai/core/contracts/agents';
import type { AiTraceSink } from '@jini-ai/core/contracts/ai-trace';
import { createAgentExecutor, createInMemoryEventLog, createRunLifecycle, resolveRunEnv } from '@jini-ai/daemon';
import { extractSessionRefFromEndEvent } from '@jini-ai/daemon/session-coordination';
import { selectRunHistoryPrompt } from '@jini-ai/daemon/run-start-decisions';
import { createAtomicWriterPort, createFileLockPort } from '@jini-ai/node-adapters/fs';
import { createProcessControlPort, nodeCommandShell } from '@jini-ai/node-adapters/process';
import { backupOriginalOnce, withFileLock, writeFileAtomicAsync, writeJsonFileAtomicAsync } from '@jini-ai/platform/fs';
import { listProcessSnapshots, stopProcesses, waitForProcessExit } from '@jini-ai/platform/process';
import { Refusal, type ChatEvent, type WorkerTurn } from '@sanaa/contracts';
import { opencodeConfiguredEnv } from './environment.js';
import { ModelUnavailable } from './errors.js';
import { cliAuthFailure, cliSignInMessage, createNativeEvents } from './native-events.js';
import { chatToolOptions, models, threadDirectory } from './profile.js';
import { incidentDetail } from './redaction.js';
import { traceTurn } from './trace.js';

const guidance = [
  'You are the Sanaa Studio creative assistant. Use only the Studio MCP tools. If a tool is missing, explain the limitation.',
  'Start by reading the current page context. For design, typography or brand work, read the active brand if present.',
  'Batch multiple layer edits at the current revision so the whole change is one undo step.',
  'Use in-app tools for all Studio changes. If a tool requests approval, wait for the tool result before reporting the action as done.',
].join(' ');

type NativeTurn = {
  turn: WorkerTurn & { provider: keyof typeof models }; env: NodeJS.ProcessEnv; state: string;
  signal: AbortSignal; emit(event: ChatEvent): void; spawned(): void; commandGuidance: string; trace?: AiTraceSink;
};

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

async function executeNative(required: NativeTurn, recorder: ReturnType<typeof traceTurn>) {
  const { turn, state, env, signal, emit } = required;
  const cwd = join(state, threadDirectory);
  await mkdir(cwd, { recursive: true, mode: 0o700 });
  const lifecycle = createRunLifecycle({ eventLog: createInMemoryEventLog({}, { maxEntriesPerRun: 4096 }) }, { slowRunThresholdMs: null });
  const runId = turn.id;
  const native = createNativeAgentRuntime({ env });
  const events = createNativeEvents({ emit, token: turn.token, provider: turn.provider });
  let stream: Awaited<ReturnType<typeof observeNative>> | undefined;
  const cancel = () => { void lifecycle.cancel({ runId, reason: 'Studio stopped the reply' }).catch(() => undefined); };
  try {
    await lifecycle.start({ contextRef: runId }, { runId, agentId: turn.provider });
    stream = await observeNative({ lifecycle, runId, events, recorder });
    signal.addEventListener('abort', cancel, { once: true });
    signal.throwIfAborted();
    await launch({ ...required, cwd, lifecycle, native, recorder });
    const terminal = await lifecycle.waitForTerminal({ runId });
    signal.throwIfAborted();
    events.finish({ state: terminal.state, ...stream.exit() });
    const def = native.getAgentDef({ id: turn.provider });
    return { session: def?.resumesSessionViaCli ? stream.session() : undefined };
  } finally {
    signal.removeEventListener('abort', cancel);
    stream?.unsubscribe();
    await native.dispose({});
  }
}

async function observeNative({ lifecycle, runId, events, recorder }: {
  lifecycle: ReturnType<typeof createRunLifecycle>; runId: string;
  events: ReturnType<typeof createNativeEvents>; recorder: ReturnType<typeof traceTurn>;
}) {
  let session: string | undefined;
  let exit: { code: number | null; signal?: string | null } | undefined;
  let authFailed = false;
  let stderr = '';
  const subscription = await lifecycle.stream({ runId, onEvent: event => {
    switch (event.kind) {
      case 'end':
        session = extractSessionRefFromEndEvent({ event });
        exit = event.payload;
        break;
      case 'agent':
        events.observe(event.payload);
        recorder.observe(event.payload);
        break;
      case 'error':
        authFailed ||= cliAuthFailure(event.payload.message, event.payload.error?.code);
        break;
      case 'stderr':
        stderr = (stderr + event.payload.chunk).slice(-8192);
        break;
    }
  } });
  return { session: () => session, exit: () => ({ ...exit, authFailed: authFailed || cliAuthFailure(stderr) }),
    unsubscribe: () => { if (subscription.kind === 'ok') subscription.unsubscribe(); } };
}

async function launch(required: NativeTurn & {
  cwd: string; lifecycle: ReturnType<typeof createRunLifecycle>; native: ReturnType<typeof createNativeAgentRuntime>;
  recorder: ReturnType<typeof traceTurn>;
}) {
  const { cwd, env, lifecycle, state, turn, native, signal } = required;
  const agentRuntime = bindChatAgentRuntime(native, join(state, 'codex-state'));
  const executor = createAgentExecutor({ lifecycle, hostEnv: env, agentRuntime, runtime: {
    spawn(args, options) {
      signal.throwIfAborted();
      const child = spawnAgentProcess(args, options);
      child.once('spawn', required.spawned);
      return child;
    },
    processes: createProcessControlPort({ functions: { listProcessSnapshots, stopProcesses, waitForProcessExit } }),
    fileLock: createFileLockPort({ withFileLock }),
    writer: createAtomicWriterPort({ backupOriginalOnce, writeFileAtomicAsync, writeJsonFileAtomicAsync }),
    commandShell: nodeCommandShell({ env }),
  } }, { processSupervisor: { supervisorPath: process.env.SANAA_AGENT_SUPERVISOR }, mcpJsonInjection: {
    command: process.execPath, daemonUrl: new URL(turn.endpoint).origin, httpPolicy: 'required',
    toolApprovalOwner: 'host', probeOnFailure: false,
    prepareHttp: async () => ({ url: turn.endpoint, token: turn.token, close: async () => undefined }),
  } });
  const coldStartContext = turn.history ? 'Previous Studio conversation (context only):\n' + turn.history + '\n\nCurrent user message:\n' + turn.message : undefined;
  const prompt = selectRunHistoryPrompt({ prompt: turn.message, coldStartContext, resumeSessionId: turn.session, carriesOwnMemory: true });
  const policy = chatToolOptions(turn.provider);
  const model = await launchModel({ native, agentRuntime, provider: turn.provider, cwd, env, policy });
  required.recorder.start(model);
  await executor.run({ runId: turn.id, agentId: turn.provider, prompt, cwd }, {
    model, reasoning: turn.reasoning, env: chatRunEnvironment(turn.provider, env),
    ...policy,
    systemPromptOverlay: guidance + ' ' + required.commandGuidance, resumeSessionId: turn.session,
  }).catch(error => {
    signal.throwIfAborted();
    // The CLI may print credentials, local paths or prompt fragments in launch diagnostics.
    throw new Refusal('unavailable', launchMessage(error));
  });
}

function bindChatAgentRuntime(runtime: ReturnType<typeof createNativeAgentRuntime>, codexSessionStoreDir: string): ReturnType<typeof createAgentRuntimeBindings> {
  const bindings = createAgentRuntimeBindings({ runtime }, { codexSessionStoreDir });
  const discovery = getRuntimeModelDiscoveryDeps({ state: runtime.state });
  const deps: ModelDiscoveryDeps = {
    ...discovery,
    process: {
      // Node can add its own variables to a supplied spawn env. Keep the launch context stable across discovery and validation.
      run: input => discovery.process.run({ ...input, context: { ...input.context, env: { ...input.context.env } } }),
    },
  };
  return {
    ...bindings,
    models: { ...bindings.models, resolveForLaunch: (required, options) => resolveModelForLaunch({ ...required, deps }, options) },
  };
}

function chatRunEnvironment(provider: keyof typeof models, env: NodeJS.ProcessEnv) {
  // Start with Jini's allowlist. Load the Studio bridge eagerly without Claude's native ToolSearch.
  const base = resolveRunEnv({ input: {}, hostEnv: env });
  if (provider === 'claude') return { ...base, ENABLE_TOOL_SEARCH: 'false', ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
  return provider === 'opencode' ? { ...base, ...opencodeConfiguredEnv(env) } : base;
}

// The pin is a preference for Claude and Codex: installed CLIs advertise different model lists, so launch the pin
// only when the CLI lists it, and otherwise the first concrete model the CLI reports. Discovery failures keep the pin.
// An alias pin such as `sonnet` counts as listed: it is a CLI row of its own, never a concrete one.
// OpenCode has exactly one supported model, so it never falls back: an unlisted or undiscovered pin is refused.
async function launchModel(required: {
  native: ReturnType<typeof createNativeAgentRuntime>; agentRuntime: ReturnType<typeof createAgentRuntimeBindings>;
  provider: keyof typeof models; cwd: string; env: NodeJS.ProcessEnv; policy: ReturnType<typeof chatToolOptions>;
}) {
  const { native, agentRuntime, provider, cwd, env, policy } = required;
  const preferred: string = models[provider];
  const def = native.getAgentDef({ id: provider });
  if (!def) throw new Refusal('unavailable', 'Studio could not find the selected CLI.');
  // Check before model discovery too. Never resolve an ASK by granting personal MCP or native tools.
  const plan = agentRuntime.launch.planRun({ def, policy });
  if (plan.verdict !== 'RUN' || plan.loadsOwn || !plan.bridged) {
    throw new Refusal('unavailable', def.name + ' cannot be restricted to Studio MCP tools. Choose another provider.');
  }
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
  return new ModelUnavailable('OpenCode cannot launch subq/subq-savant-1.4. Check that the CLI lists this model.');
}

function launchMessage(error: unknown) {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  if (error instanceof Error && cliAuthFailure(error.message, code)) return cliSignInMessage;
  return code === 'AGENT_MODEL_UNRESOLVED' ? 'The pinned model is not available for this CLI.'
    : 'Studio could not start the CLI with its MCP tools.';
}

/** The pin when the CLI lists it as any row (alias or concrete), else the CLI's first concrete model. */
export function pickModel(preferred: string, rows: readonly { id: string; identityKind?: string }[]) {
  return selectCatalogLaunchModel({ preferred, models: rows });
}
