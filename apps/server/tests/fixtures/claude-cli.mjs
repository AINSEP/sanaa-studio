// Scripted stream-json fixture. Only the Studio test host receives requests.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const session = 'a13b9415-dcb9-4d76-a87b-6e318e9cde73';
const model = 'claude-sonnet-5-5';
// The test host leaves this marker beside the script when Use personal settings is on.
const personal = existsSync(new URL('./personal', import.meta.url));
// And this one when Full CLI access is on.
const full = existsSync(new URL('./full', import.meta.url));
// Jini runs a chat that can hold a delete over one live process, which stays up between turns and takes the tool
// servers and the permission hook as control requests, as the real CLI does.
const live = args.includes('--replay-user-messages');
let liveServers = {};
/** The hook answers this fixture is waiting for, by request id. */
const hooks = new Map();
const reviewFixtures = [
  { trigger: 'fixture delete', name: 'Bash', input: { command: 'rm -rf fixture-folder' },
    allowed: 'Fixture deleted the folder.', refused: 'Fixture kept the folder.' },
  { trigger: 'fixture media', name: 'mcp__personal__create_video', input: { prompt: 'A test clip' },
    allowed: 'Fixture generated media.', refused: 'Fixture skipped generation.' },
  { trigger: 'fixture publication', name: 'mcp__personal__publish_post', input: { body: 'A test announcement' },
    allowed: 'Fixture published the post.', refused: 'Fixture kept the draft.' },
];
const lines = createInterface({ input: process.stdin });
let turns = Promise.resolve();
lines.on('line', line => {
  const frame = JSON.parse(line);
  if (frame.type === 'control_response') return hooks.get(frame.response.request_id)?.(frame.response.response);
  assertSettingSources();
  if (frame.type === 'control_request') return control(frame);
  if (frame.type === 'user') answer(frame);
});

function assertSettingSources() {
  if (personal) assert.ok(!args.includes('--setting-sources'));
  else assert.equal(option('--setting-sources'), '');
}

function answer(frame) {
  const prompt = JSON.stringify(frame.message.content);
  // Replaying the owner's message is how the real CLI acknowledges it.
  if (live) emit({ type: 'user', uuid: frame.uuid, message: frame.message, session_id: session });
  // What this launch and turn were given, for tests that check them.
  appendFileSync(new URL('./calls.jsonl', import.meta.url), JSON.stringify({ args, cwd: process.cwd(), prompt, pid: process.pid }) + '\n');
  turns = turns.then(() => reply(prompt)).then(endOneShot).catch(error => fail(error.stack));
}

/** A one-shot launch answers one message and leaves. */
function endOneShot() {
  if (!live) lines.close();
}

function control({ request_id, request }) {
  if (request.subtype === 'mcp_set_servers') liveServers = request.servers;
  // Listing models never needs MCP servers, whatever the setting.
  if (!live) assert.ok(args.includes('--strict-mcp-config'));
  const models = [{ value: 'sonnet', resolvedModel: model, displayName: 'Sonnet' }];
  emit({ type: 'control_response', response: { subtype: 'success', request_id, response: { models } } });
}

function option(flag) {
  assert.ok(args.includes(flag), flag);
  return args[args.indexOf(flag) + 1];
}
function emit(frame) { process.stdout.write(JSON.stringify(frame) + '\n'); }

async function reply(prompt) {
  assert.match(prompt, /fixture/);
  assert.equal(option('--allowedTools'), 'mcp__jini__*');
  assert.equal(process.env.ENABLE_TOOL_SEARCH, 'false');
  if (full) assertFullAccess();
  else assertLocked();
  if (personal) assertPersonalSetup();
  else assertStudioOnly();
  const mcpServers = await toolServers();
  // Jini merges the chat folder's own .mcp.json into the staged file only when personal settings are on.
  assert.deepEqual(Object.keys(mcpServers).sort(), personal ? ['jini', 'personal'] : ['jini']);
  failOnRequest(prompt);
  emit({ type: 'system', subtype: 'init', session_id: session, model, mcp_servers: [{ name: 'jini', status: 'connected' }] });
  const call = reviewFixtures.find(({ trigger }) => prompt.includes(trigger));
  if (call) return askToUseTool(call);
  if (prompt.includes('fixture tool only')) return toolOnly(mcpServers.jini);
  const route = await readRoute(mcpServers.jini);
  const resumed = args.includes('--resume') && option('--resume') === session;
  const text = (resumed ? 'Resumed' : 'Started') + ' fixture at ' + route;
  emit({ type: 'assistant', message: { id: 'msg-1', model, content: [{ type: 'text', text }] } });
  if (prompt.includes('wait for fixture stop')) {
    // The full stop marks the end of the number for tests which read it from a reply split into deltas.
    const waiting = 'Waiting in fixture process ' + process.pid + '.';
    emit({ type: 'assistant', message: { id: 'msg-2', model, content: [{ type: 'text', text: waiting }] } });
    await new Promise(resolve => setInterval(resolve, 60_000));
  }
  emit({ type: 'result', subtype: 'success', session_id: session, stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 7 } });
}

async function toolServers() {
  return live ? liveServers : JSON.parse(await readFile(option('--mcp-config'), 'utf8')).mcpServers;
}

function failOnRequest(prompt) {
  if (prompt.includes('fixture auth error')) fail('HTTP 401 Unauthorized from the fixture provider.');
  // The real CLI's wording for a resume id it no longer has.
  if (prompt.includes('fixture lost session') && args.includes('--resume')) fail('No conversation found with session ID: ' + option('--resume'));
}
function fail(message) {
  process.stderr.write(message + '\n');
  process.exit(1);
}

function assertFullAccess() {
  assert.equal(option('--permission-mode'), 'bypassPermissions');
  assert.ok(!args.includes('--disallowedTools'), args.join(' '));
}
function assertLocked() {
  assert.ok(!args.includes('bypassPermissions'));
  const denied = args.slice(args.indexOf('--disallowedTools') + 1, args.indexOf('--allowedTools'));
  for (const tool of ['Bash', 'Read', 'Write', 'WebFetch', 'REPL']) assert.ok(denied.includes(tool), tool);
}
function assertStudioOnly() {
  assert.ok(args.includes('--strict-mcp-config'));
  assert.equal(process.env.ENABLE_CLAUDEAI_MCP_SERVERS, 'false');
  // A locked chat also stages settings that disable hooks; a full one only drops the owner's setting sources.
  if (!full) assert.ok(JSON.parse(option('--settings')).disableAllHooks);
}
// Without these flags the real CLI reads the owner's own MCP servers, settings, skills and connectors.
function assertPersonalSetup() {
  for (const flag of ['--strict-mcp-config', '--disable-slash-commands']) assert.ok(!args.includes(flag), flag);
  // A live launch adds only Jini's own turn guard; nothing else may replace the owner's settings.
  if (!live) assert.ok(!args.includes('--settings'));
  else {
    const { crossSessionInbound, hooks: added, ...others } = JSON.parse(option('--settings'));
    assert.deepEqual([crossSessionInbound, Object.keys(added), others], ['accept', ['PreToolUse'], {}]);
  }
  assert.equal(process.env.ENABLE_CLAUDEAI_MCP_SERVERS, undefined);
}

async function askToUseTool({ name, input, allowed, refused }) {
  const id = 'toolu_fixture_action';
  emit({ type: 'assistant', message: { id: 'msg-1', model, content: [{ type: 'tool_use', id, name, input }] } });
  const answered = new Promise(resolve => hooks.set('hook-1', resolve));
  emit({ type: 'control_request', request_id: 'hook-1', request: { subtype: 'hook_callback', callback_id: 'owner-turn',
    tool_use_id: id, input: { hook_event_name: 'PreToolUse', tool_name: name, tool_input: input, cwd: process.cwd(), tool_use_id: id } } });
  const denied = (await answered).hookSpecificOutput?.permissionDecision === 'deny';
  emit({ type: 'assistant', message: { id: 'msg-2', model, content: [{ type: 'text', text: denied ? refused : allowed }] } });
  emit({ type: 'result', subtype: 'success', session_id: session, stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 2 } });
}

async function toolOnly(server) {
  const name = 'mcp__jini__execute_readonly_delegated_tool';
  emit({ type: 'assistant', message: { id: 'msg-1', model, content: [{ type: 'tool_use', id: 'toolu_fixture_1', name, input: { toolId: 'get_page_context', input: {} } }] } });
  const route = await readRoute(server);
  emit({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_fixture_1', content: route }] } });
  emit({ type: 'result', subtype: 'success', session_id: session, stop_reason: 'end_turn', usage: { input_tokens: 3, output_tokens: 2 } });
}

async function readRoute({ url, headers }) {
  const response = await fetch(url, {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_readonly_delegated_tool', arguments: { toolId: 'get_page_context', input: {} } } }),
  });
  return JSON.parse((await response.json()).result.content[0].text).route;
}
