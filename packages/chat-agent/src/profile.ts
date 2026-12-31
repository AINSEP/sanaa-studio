import { resolveNativeToolPolicy } from '@jini-ai/agent-runtime/native-tool-policy';
import type { RuntimeBuildOptions } from '@jini-ai/core/contracts/agents';
import { threadId, type CliCapabilities, type ProviderId } from '@sanaa/contracts';

export const nativeIds = ['claude', 'codex', 'opencode'] as const;
export type NativeId = typeof nativeIds[number];

// Keep the cwd stable across resumes, separate from the old shell-writable thread directory.
export const threadDirectory = 'studio-mcp-thread';

// Preserve the original thread. Parallel conversations must never collect one another's media.
export function conversationDirectory(conversationId = threadId) {
  return conversationId === threadId ? threadDirectory : conversationId + '/' + threadDirectory;
}

export const outputFolder = (runId: string) => 'studio-output-' + runId;

/** Part of every resume scope. It keeps its value whatever a turn may use, so saved chats continue. */
export const accessMode = 'restricted';

// Frozen legacy strings used ONLY as stored key text for an unpicked chat. Never passed to a CLI,
// never shown, never extended. Changing these bytes would discard saved sessions.
const legacyKeys: Partial<Record<ProviderId, string>> = Object.freeze({
  claude: 'sonnet', codex: 'gpt-6.2-sol', opencode: 'subq/subq-savant-1.4',
});

/** One provider's resume scope: its model, access policy and resolved thread cwd. A copied workspace cold-starts. */
export function sessionScope(provider: ProviderId, rest: readonly unknown[], model?: string) {
  return JSON.stringify(['cli-v1', provider, model ?? legacyKeys[provider] ?? null, ...rest]);
}

type ChatToolOptions = Pick<RuntimeBuildOptions,
  'permissionMode' | 'cliParity' | 'nativeToolAccess' | 'nativeCapabilities' |
  'allowedTools' | 'disallowedTools' | 'settingSources' | 'settings' | 'chromeIntegration'
>;

/**
 * With `fullAccess` (Studio's Full CLI access setting, on by default) the CLI runs as it does in a terminal. Without
 * it the chat is locked to Studio's MCP tools, with no native shell, file, web or read tools. There, with `personal`
 * on (owner decision 2026-12-20), the CLI also loads the owner's own MCP servers, skills, settings and memory:
 * Studio's bridge stays preapproved and other tools follow the owner's own CLI permission rules. Jini reads native
 * tools locked as a whole as personal config off, so that path switches each native capability off on its own
 * instead; the switches deny the same shell and file tools, and Codex keeps its read-only sandbox.
 */
export function chatToolOptions(provider: NativeId,
  { personal = false, fullAccess }: { personal?: boolean; fullAccess?: CliCapabilities } = {}): ChatToolOptions {
  if (fullAccess) return fullAccessOptions(provider, { personal, fullAccess });
  if (provider === 'claude') {
    const isolated = resolveNativeToolPolicy({ def: { id: provider }, policy: { allowedTools: ['mcp__jini__*'] } }, { preset: 'mcp-only' });
    if (!personal) return isolated;
    // Drop the preset's personal-off parts: blank setting sources and the settings that disable hooks, skills,
    // connectors and auto-memory and deny every tool outside the preapproved bridge.
    const { settings: _isolatedSettings, settingSources: _blankSources, ...restricted } = isolated;
    return {
      ...restricted, nativeToolAccess: true,
      nativeCapabilities: { ...restricted.nativeCapabilities, userMcp: true, userSettings: true },
      disallowedTools: restricted.disallowedTools?.filter(tool => !personalClaudeTools.has(tool)),
    };
  }
  return {
    permissionMode: accessMode, cliParity: false, nativeToolAccess: personal && provider === 'codex',
    nativeCapabilities: {
      shell: false, fileWrite: false, web: false, workflows: false, subagents: false,
      userMcp: personal, userSettings: personal, loginEnvironment: false,
    },
  };
}

/**
 * The CLI's own tools run without its permission prompts, and each ability the owner switched off is denied.
 * `personal` decides the owner's MCP servers, skills, settings and memory, as it does for a locked chat.
 * With `cliParity`, Jini also hands a picked model alias to the CLI as written instead of resolving it.
 */
function fullAccessOptions(provider: NativeId,
  { personal, fullAccess }: { personal: boolean; fullAccess: CliCapabilities }): ChatToolOptions {
  // Studio builds the CLI's environment itself, and Jini refuses some CLIs for any native ability that is off.
  const { loginEnvironment: _environment, ...abilities } = fullAccess;
  return {
    permissionMode: 'bypass', cliParity: true, nativeToolAccess: true,
    nativeCapabilities: { ...abilities, userMcp: personal, userSettings: personal },
    ...(provider === 'claude' ? { allowedTools: ['mcp__jini__*'] } : {}),
    // Jini's shell switch names only Bash; these Claude tools run commands too.
    ...(provider === 'claude' && !abilities.shell ? { disallowedTools: ['PowerShell', 'Monitor', 'REPL'] } : {}),
    ...(personal ? {} : { settingSources: [] }),
  };
}

// The Claude tools that serve personal skills and MCP servers. The MCP-only preset denies them.
const personalClaudeTools: ReadonlySet<string> = new Set([
  'Skill', 'ListSkills', 'SearchSkills', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'WaitForMcpServers', 'McpEvents',
]);
