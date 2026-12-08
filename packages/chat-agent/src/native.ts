import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createAgentRuntimeBindings, createNativeAgentRuntime } from '@jini-ai/agent-runtime';
import { LOCAL_HOST_DEFAULT_PERMISSIONS } from '@jini-ai/agent-runtime/native-tool-policy';
import { createAgentExecutor, createInMemoryEventLog, createRunLifecycle } from '@jini-ai/daemon';
import { extractSessionRefFromEndEvent } from '@jini-ai/daemon/session-coordination';
import { selectRunHistoryPrompt } from '@jini-ai/daemon/run-start-decisions';
import { createAtomicWriterPort, createFileLockPort } from '@jini-ai/node-adapters/fs';
import { createProcessControlPort, nodeCommandShell, nodeSpawnPort } from '@jini-ai/node-adapters/process';
import { backupOriginalOnce, withFileLock, writeFileAtomicAsync, writeJsonFileAtomicAsync } from '@jini-ai/platform/fs';
import { listProcessSnapshots, stopProcesses, waitForProcessExit } from '@jini-ai/platform/process';
import { Refusal, type ChatEvent, type WorkerTurn } from '@sanaa/contracts';
import { createNativeEvents } from './native-events.js';
import { accessMode, models, threadDirectory } from './profile.js';

const guidance = [
  'You are the Sanaa Studio creative assistant. Use the Studio MCP tools to read and edit Studio, never its files or database.',
  'For design, typography or brand work, also call brand.get with input {} to read the active brand’s palette, fonts, logos and voice. If none is active, keep working without brand defaults.',
  'For multiple layer edits in one artboard, use canvas.history.batch at its current revision so the whole change is one undo step.',
  'Start by reading current context: call invoke with id get_page_context and input {}. Use search_tools, then describe_tool before invoking unfamiliar tools.',
  'Use in-app tools for all Studio changes. If a tool requests approval, wait for the tool result before reporting the action as done.',
].join(' ');

type NativeTurn = {
  turn: WorkerTurn & { provider: keyof typeof models }; env: NodeJS.ProcessEnv; state: string;
  signal: AbortSignal; emit(event: ChatEvent): void; spawned(): void;
};

export async function runNative(required: NativeTurn) {
  const { turn, state, env, signal, emit } = required;
  const cwd = join(state, threadDirectory);
  await mkdir(cwd, { recursive: true, mode: 0o700 });
  const lifecycle = createRunLifecycle({ eventLog: createInMemoryEventLog({}, { maxEntriesPerRun: 4096 }) }, { slowRunThresholdMs: null });
  const runId = turn.id;
  const native = createNativeAgentRuntime({ env });
  const events = createNativeEvents({ emit, token: turn.token });
  let session: string | undefined;
  await lifecycle.start({ contextRef: runId }, { runId, agentId: turn.provider });
  const subscription = await lifecycle.stream({ runId, onEvent: event => {
    if (event.kind === 'end') session = extractSessionRefFromEndEvent({ event });
    if (event.kind === 'agent') events.observe(event.payload);
  } });
  const cancel = () => { void lifecycle.cancel({ runId, reason: 'Studio stopped the reply' }).catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    signal.throwIfAborted();
    await launch({ ...required, cwd, lifecycle, native });
    const terminal = await lifecycle.waitForTerminal({ runId });
    signal.throwIfAborted();
    if (terminal.state !== 'succeeded' || !events.hasText()) throw new Refusal('unavailable', 'The CLI did not complete a reply. Check its sign-in and try again.');
    const def = native.getAgentDef({ id: turn.provider });
    return { session: def?.resumesSessionViaCli ? session : undefined };
  } finally {
    signal.removeEventListener('abort', cancel);
    if (subscription.kind === 'ok') subscription.unsubscribe();
    await native.dispose({});
  }
}

async function launch(required: NativeTurn & {
  cwd: string; lifecycle: ReturnType<typeof createRunLifecycle>; native: ReturnType<typeof createNativeAgentRuntime>;
}) {
  const { cwd, env, lifecycle, state, turn, native, signal } = required;
  const agentRuntime = createAgentRuntimeBindings({ runtime: native }, { codexSessionStoreDir: join(state, 'codex-state') });
  const executor = createAgentExecutor({ lifecycle, hostEnv: env, agentRuntime, runtime: {
    spawn(args, options) {
      signal.throwIfAborted();
      const child = nodeSpawnPort(args, options);
      child.once('spawn', required.spawned);
      return child;
    },
    processes: createProcessControlPort({ functions: { listProcessSnapshots, stopProcesses, waitForProcessExit } }),
    fileLock: createFileLockPort({ withFileLock }),
    writer: createAtomicWriterPort({ backupOriginalOnce, writeFileAtomicAsync, writeJsonFileAtomicAsync }),
    commandShell: nodeCommandShell({ env }),
  } }, { mcpJsonInjection: {
    command: process.execPath, daemonUrl: new URL(turn.endpoint).origin, httpPolicy: 'required',
    toolApprovalOwner: 'host', probeOnFailure: false,
    prepareHttp: async () => ({ url: turn.endpoint, token: turn.token, close: async () => undefined }),
  } });
  const coldStartContext = turn.history ? 'Previous Studio conversation (context only):\n' + turn.history + '\n\nCurrent user message:\n' + turn.message : undefined;
  const prompt = selectRunHistoryPrompt({ prompt: turn.message, coldStartContext, resumeSessionId: turn.session, carriesOwnMemory: true });
  const model = await launchModel({ native, agentRuntime, provider: turn.provider, cwd, env });
  await executor.run({ runId: turn.id, agentId: turn.provider, prompt, cwd }, {
    model, reasoning: turn.reasoning,
    ...(turn.provider === 'claude' ? { allowedTools: ['mcp__jini__*'] } : {}), systemPromptOverlay: guidance, resumeSessionId: turn.session,
    permissionMode: accessMode, nativeToolAccess: true, nativeCapabilities: LOCAL_HOST_DEFAULT_PERMISSIONS.capabilities, cliParity: true,
  }).catch(error => {
    signal.throwIfAborted();
    // The CLI may print credentials, local paths or prompt fragments in launch diagnostics.
    throw new Refusal('unavailable', launchMessage(error));
  });
}

// The pin is a preference: installed CLIs advertise different model lists, so launch the pin only when the
// CLI lists it, and otherwise the first concrete model the CLI reports. Discovery failures keep the pin.
async function launchModel(required: {
  native: ReturnType<typeof createNativeAgentRuntime>; agentRuntime: ReturnType<typeof createAgentRuntimeBindings>;
  provider: keyof typeof models; cwd: string; env: NodeJS.ProcessEnv;
}) {
  const { native, agentRuntime, provider, cwd, env } = required;
  const preferred: string = models[provider];
  const def = native.getAgentDef({ id: provider });
  if (!def) return preferred;
  try {
    const { catalog } = await agentRuntime.models.resolveForLaunch({ def, context: { executable: def.bin, cwd, env, model: preferred } });
    const concrete = (catalog?.models ?? []).filter(row => row.identityKind === 'concrete').map(row => row.id);
    return concrete.includes(preferred) ? preferred : concrete[0] ?? preferred;
  } catch {
    return preferred;
  }
}

function launchMessage(error: unknown) {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  return code === 'AGENT_MODEL_UNRESOLVED' ? 'The pinned model is not available for this CLI. Update the CLI and recheck sign-in.'
    : 'Studio could not start the CLI with its MCP tools. Check the installation and sign-in.';
}
