import { resolveNativeToolPolicy } from '@jini-ai/agent-runtime/native-tool-policy';
import type { RuntimeBuildOptions } from '@jini-ai/core/contracts/agents';

// The selector offers providers, not arbitrary CLI arguments or model names.
export const models = { claude: 'sonnet', codex: 'gpt-6.2-sol', opencode: 'subq/subq-savant-1.4' } as const;
// Keep the cwd stable across resumes, separate from the old shell-writable thread directory.
export const threadDirectory = 'studio-mcp-thread';
export const accessMode = 'restricted';

type ChatToolOptions = Pick<RuntimeBuildOptions,
  'permissionMode' | 'cliParity' | 'nativeToolAccess' | 'nativeCapabilities' |
  'allowedTools' | 'disallowedTools' | 'settingSources' | 'settings' | 'chromeIntegration'
>;

export function chatToolOptions(provider: keyof typeof models): ChatToolOptions {
  if (provider === 'claude') {
    return resolveNativeToolPolicy({ def: { id: provider }, policy: { allowedTools: ['mcp__jini__*'] } }, { preset: 'mcp-only' });
  }
  return {
    permissionMode: accessMode, cliParity: false, nativeToolAccess: false,
    nativeCapabilities: {
      shell: false, fileWrite: false, web: false, workflows: false, subagents: false,
      userMcp: false, userSettings: false, loginEnvironment: false,
    },
  };
}
