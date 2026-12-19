import type { NativeCapabilities } from '@jini-ai/core/contracts/agents';

// The selector offers providers, not arbitrary CLI arguments or model names.
export const models = { claude: 'sonnet', codex: 'gpt-6.2-sol', opencode: 'subq/subq-savant-1.4' } as const;
// Keep the cwd stable across resumes, separate from the old shell-writable thread directory.
export const threadDirectory = 'studio-mcp-thread';
export const accessMode = 'restricted';

// Jini denies shell, writes, web, workflows and subagents. Claude's allowedTools only
// pre-approves calls, so also deny its other built-ins, including reads and code execution.
const claudeTools = {
  allowedTools: ['mcp__jini__*'],
  disallowedTools: [
    'Read', 'Glob', 'Grep', 'LS', 'NotebookRead', 'LSP', 'PowerShell', 'Monitor', 'REPL', 'Skill',
    'TaskOutput', 'TaskStop', 'TaskCreate', 'TaskGet', 'TaskList', 'TaskUpdate', 'TodoWrite',
    'EnterPlanMode', 'ExitPlanMode', 'AskUserQuestion', 'ScheduleWakeup', 'SendMessage', 'ListAgents',
    'TeamCreate', 'TeamDelete', 'SubagentHandback', 'Artifact', 'CodeHost', 'PushNotification',
    'SendFeedback', 'SendUserFile', 'ShareOnboardingGuide', 'ReportFindings', 'ListPlugins', 'ListSkills',
    'SearchPlugins', 'SearchSkills', 'SuggestPluginInstall', 'SuggestSkills', 'propose_skills',
    'ListMcpResourcesTool', 'ReadMcpResourceTool', 'McpEvents', 'ToolSearch', 'WaitForMcpServers',
  ],
  settingSources: [],
  settings: JSON.stringify({
    disableAllHooks: true, disableClaudeAiConnectors: true, disableSkillShellExecution: true,
    disableBundledSkills: true, autoMemoryEnabled: false, permissions: { defaultMode: 'dontAsk' },
  }),
  chromeIntegration: false,
} as const;

export function chatToolOptions(provider: keyof typeof models) {
  return {
    permissionMode: accessMode, cliParity: false, nativeToolAccess: false,
    nativeCapabilities: {
      shell: false, fileWrite: false, web: false, workflows: false, subagents: false,
      userMcp: false, userSettings: false, loginEnvironment: false,
    } satisfies NativeCapabilities,
    ...(provider === 'claude' ? claudeTools : {}),
  } as const;
}
