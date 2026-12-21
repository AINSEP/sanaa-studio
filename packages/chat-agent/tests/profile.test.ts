import assert from 'node:assert/strict';
import test from 'node:test';
import { claudeAgentDef, codexAgentDef, opencodeAgentDef, planRun } from '@jini-ai/agent-runtime';
import { baseEnvironment } from '../src/environment.js';
import { chatToolOptions } from '../src/profile.js';

for (const provider of ['claude', 'codex', 'opencode'] as const) {
  test(provider + ' requests no native tools or personal configuration', () => {
    const options = chatToolOptions(provider);
    assert.equal(options.permissionMode, 'restricted');
    assert.equal(options.nativeToolAccess, false);
    assert.equal(options.cliParity, false);
    assert.deepEqual(options.nativeCapabilities, {
      shell: false, fileWrite: false, web: false, workflows: false, subagents: false,
      userMcp: false, userSettings: false, loginEnvironment: false,
    });
    assert.deepEqual(options.allowedTools, provider === 'claude' ? ['mcp__jini__*'] : undefined);
  });
}

test('Claude isolates the Studio bridge and denies native tools on start and resume', () => {
  const options = chatToolOptions('claude');
  assert.deepEqual(planRun({ def: claudeAgentDef, policy: options }), { verdict: 'RUN', loadsOwn: false, bridged: true });
  assert.deepEqual(options.settingSources, []);
  assert.equal(options.chromeIntegration, false);
  assert.equal(JSON.parse(options.settings!).disableAllHooks, true);
  for (const resumeSessionId of [undefined, 'prior']) {
    const args = claudeAgentDef.buildArgs({ prompt: '', imagePaths: [] }, {
      options, runtimeContext: { mcpJsonPath: 'bridge.json', resumeSessionId },
    });
    assert.ok(args.includes('--strict-mcp-config') && args.includes('--disable-slash-commands'));
    assert.equal(args[args.indexOf('--setting-sources') + 1], '');
    assert.ok(!args.includes('bypassPermissions'));
    const denied = args.slice(args.indexOf('--disallowedTools') + 1, args.indexOf('--allowedTools'));
    for (const tool of ['Bash', 'PowerShell', 'Monitor', 'Read', 'Grep', 'Glob', 'Edit', 'Write', 'REPL', 'WebFetch', 'WebSearch', 'Agent']) {
      assert.ok(denied.includes(tool), tool);
    }
  }
});

test('Use personal settings loads the owner\'s CLI config and still denies native tools', () => {
  const claude = chatToolOptions('claude', { personal: true });
  assert.deepEqual(planRun({ def: claudeAgentDef, policy: claude }), { verdict: 'RUN', loadsOwn: true, bridged: true });
  const args = claudeAgentDef.buildArgs({ prompt: '', imagePaths: [] }, { options: claude, runtimeContext: { mcpJsonPath: 'bridge.json' } });
  assert.ok(!args.includes('--strict-mcp-config') && !args.includes('--setting-sources') && !args.includes('--settings'));
  assert.deepEqual(args.slice(args.indexOf('--allowedTools') + 1), ['mcp__jini__*']);
  const denied = args.slice(args.indexOf('--disallowedTools') + 1, args.indexOf('--allowedTools'));
  for (const tool of ['Bash', 'PowerShell', 'Read', 'Grep', 'Glob', 'Edit', 'Write', 'WebFetch', 'WebSearch', 'Agent']) {
    assert.ok(denied.includes(tool), tool);
  }
  assert.ok(!denied.includes('Skill'));
  const codex = chatToolOptions('codex', { personal: true });
  assert.deepEqual(planRun({ def: codexAgentDef, policy: codex }), { verdict: 'RUN', loadsOwn: true, bridged: true });
  const codexArgs = codexAgentDef.buildArgs({ prompt: '', imagePaths: [] }, { options: codex, runtimeContext: {} }).join(' ');
  for (const off of ['features.shell_tool=false', 'features.apply_patch_freeform=false', 'web_search="disabled"', 'features.multi_agent=false']) {
    assert.ok(codexArgs.includes(off), off);
  }
  assert.ok(!codexArgs.includes('features.plugins=false') && !codexArgs.includes('features.apps=false'));
});

test('Jini isolates Codex and still requires extra grants for OpenCode', () => {
  const codex = planRun({ def: codexAgentDef, policy: chatToolOptions('codex') });
  const opencode = planRun({ def: opencodeAgentDef, policy: chatToolOptions('opencode') });
  assert.deepEqual(codex, { verdict: 'RUN', loadsOwn: false, bridged: true });
  assert.ok(opencode.verdict === 'ASK' && opencode.keys.includes('shell'));
});

test('the chat environment drops CLI configuration overrides', () => {
  const overrides = { CLAUDE_CONFIG_DIR: 'other', CODEX_HOME: 'other', OPENCODE_CONFIG_CONTENT: '{}',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '0', ENABLE_CLAUDEAI_MCP_SERVERS: 'true', NODE_OPTIONS: 'other' };
  const env = baseEnvironment(overrides);
  const values: Record<string, string | undefined> = env;
  for (const key of Object.keys(overrides)) assert.equal(values[key], undefined);
});
