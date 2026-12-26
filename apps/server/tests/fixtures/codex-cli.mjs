// Deliberately scripted CLI wire fixture. It never calls any model API.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const args = process.argv.slice(2);
// The test host leaves this marker beside the script when Use personal settings is on.
const personal = existsSync(new URL('./personal', import.meta.url));
// And this one when Full CLI access is on.
const full = existsSync(new URL('./full', import.meta.url));
if (args.includes('exec')) await reply();
else process.exitCode = 1;

function show(value) { process.stdout.write(value + '\n'); }
function emit(value) { show(JSON.stringify(value)); }

async function reply() {
  const userPrompt = await readPrompt();
  // What this launch and turn were given, for tests that check them.
  appendFileSync(new URL('./calls.jsonl', import.meta.url), JSON.stringify({ args, cwd: process.cwd(), prompt: userPrompt, pid: process.pid }) + '\n');
  const config = await readFile(join(process.env.CODEX_HOME, 'config.toml'), 'utf8');
  assertScope(config);
  const stanza = config.split('[mcp_servers.jini]')[1];
  const url = JSON.parse(stanza.match(/\burl = ("[^"]*")/)[1]);
  const authorization = JSON.parse(stanza.match(/Authorization = ("[^"]*")/)[1]);
  const session = 'a13b9415-dcb9-4d76-a87b-6e318e9cde73';
  emit({ type: 'thread.started', thread_id: session });
  emit({ type: 'turn.started' });
  if (userPrompt.includes('fixture auth error')) {
    emit({ type: 'turn.failed', error: { message: 'HTTP 401 Unauthorized from the fixture provider.' } });
    return;
  }
  const response = await fetch(url, {
    method: 'POST', headers: { authorization, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_readonly_delegated_tool', arguments: { toolId: 'get_page_context', input: {} } } }),
  });
  const content = JSON.parse((await response.json()).result.content[0].text);
  const resumed = args.includes('resume') && args.includes(session);
  if (process.env.OPENAI_API_KEY) throw new Error('Fixture unexpectedly inherited an API key.');
  if (!userPrompt.includes('fixture')) throw new Error('CLI did not receive prompt on stdin.');
  if (userPrompt.includes('fixture tool only')) {
    emit({ type: 'item.completed', item: { id: 'tool-1', type: 'mcp_tool_call', server: 'jini',
      tool: 'execute_readonly_delegated_tool', status: 'completed', result: { content: [{ type: 'text', text: JSON.stringify(content) }] } } });
  } else {
    emit({ type: 'item.completed', item: { id: 'text-1', type: 'agent_message', text: (resumed ? 'Resumed' : 'Started') + ' fixture at ' + content.route } });
  }
  if (userPrompt.includes('wait for fixture stop')) {
    emit({ type: 'item.completed', item: { id: 'text-2', type: 'agent_message', text: 'Waiting in fixture process ' + process.pid + '.' } });
    await new Promise(resolve => setInterval(resolve, 60_000));
  }
  emit({ type: 'turn.completed', usage: { input_tokens: 3, output_tokens: 7 } });
}
// Native tools follow Full CLI access. The owner's MCP servers, plugins and apps follow Use personal settings.
function assertScope(config) {
  const servers = [...config.matchAll(/^\[mcp_servers\.([\w-]+)\]$/gm)].map(match => match[1]);
  assert.deepEqual(servers.sort(), personal ? ['jini', 'personal'] : ['jini']);
  if (full) {
    assert.ok(args.includes('sandbox_mode="danger-full-access"') || args.includes('danger-full-access'), args.join(' '));
    assert.ok(args.includes('approval_policy="never"'));
  } else assert.ok(args.includes('sandbox_mode="read-only"'));
  for (const feature of ['shell_tool', 'unified_exec']) assert.equal(args.includes('features.' + feature + '=false'), !full, feature);
  for (const feature of ['plugins', 'apps', 'skill_mcp_dependency_install']) {
    assert.equal(args.includes('features.' + feature + '=false'), !personal, feature);
  }
}

async function readPrompt() {
  let prompt = '';
  for await (const chunk of process.stdin) prompt += chunk;
  return prompt;
}
