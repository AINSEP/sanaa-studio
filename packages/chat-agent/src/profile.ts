import { resolveNativeToolPolicy } from '@jini-ai/agent-runtime/native-tool-policy';
import type { RuntimeBuildOptions } from '@jini-ai/core/contracts/agents';
import type { ProviderId } from '@sanaa/contracts';

// The selector offers providers, not arbitrary CLI arguments or model names.
export const models = { claude: 'sonnet', codex: 'gpt-6.2-sol', opencode: 'subq/subq-savant-1.4' } as const;
// Keep the cwd stable across resumes, separate from the old shell-writable thread directory.
export const threadDirectory = 'studio-mcp-thread';
export const accessMode = 'restricted';

/** One provider's resume scope: its model, access policy and resolved thread cwd. A copied workspace cold-starts. */
export function sessionScope(provider: ProviderId, rest: readonly unknown[], model?: string) {
  const pinned = provider in models ? models[provider as keyof typeof models] : undefined;
  return JSON.stringify(['cli-v1', provider, model ?? pinned, ...rest]);
}

type ChatToolOptions = Pick<RuntimeBuildOptions,
  'permissionMode' | 'cliParity' | 'nativeToolAccess' | 'nativeCapabilities' |
  'allowedTools' | 'disallowedTools' | 'settingSources' | 'settings' | 'chromeIntegration'
>;

/**
 * Studio chats run Studio's MCP tools without native shell, file, web or read tools. With `personal` on (owner decision
 * 2026-12-20) the CLI also loads the owner's own MCP servers, skills, settings and memory: Studio's bridge stays
 * preapproved and other tools follow the owner's own CLI permission rules. Jini reads native tools locked as a whole
 * as personal config off, so that path switches each native capability off on its own instead; the switches deny the
 * same shell and file tools, and Codex keeps its read-only sandbox. Off keeps the app-only configuration.
 */
export function chatToolOptions(provider: keyof typeof models, { personal = false }: { personal?: boolean } = {}): ChatToolOptions {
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

// The Claude tools that serve personal skills and MCP servers. The MCP-only preset denies them.
const personalClaudeTools: ReadonlySet<string> = new Set([
  'Skill', 'ListSkills', 'SearchSkills', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'WaitForMcpServers', 'McpEvents',
]);
