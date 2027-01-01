// Deliberately scripted CLI wire fixture. It never calls any model API.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
// The test host leaves this marker beside the script when Use personal settings is on.
const personal = existsSync(new URL('./personal', import.meta.url));
// And this one when Full CLI access is on.
const full = existsSync(new URL('./full', import.meta.url));
const session = 'a13b9415-dcb9-4d76-a87b-6e318e9cde73';
// Jini runs a chat that can hold a delete over `codex app-server`; a locked chat still uses `codex exec`.
if (args.includes('app-server')) await serve();
else if (args.includes('exec')) await exec();
else process.exitCode = 1;

function show(value) { process.stdout.write(value + '\n'); }
function emit(value) { show(JSON.stringify(value)); }

async function exec() {
  await reply({ prompt: await readPrompt(), resumed: args.includes('resume') && args.includes(session), images: [] }, {
    started: () => { emit({ type: 'thread.started', thread_id: session }); emit({ type: 'turn.started' }); },
    failed: error => emit({ type: 'turn.failed', error }),
    text: (id, text) => emit({ type: 'item.completed', item: { id, type: 'agent_message', text } }),
    tool: (id, result) => emit({ type: 'item.completed', item: { id, type: 'mcp_tool_call', server: 'jini',
      tool: 'execute_readonly_delegated_tool', status: 'completed', result } }),
    completed: () => emit({ type: 'turn.completed', usage: { input_tokens: 3, output_tokens: 7 } }),
  });
}

/** The same turn over the app server's line protocol. It stays up between turns. */
async function serve() {
  const answers = new Map();
  let resumed = false;
  let turns = 0;
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params, result } = JSON.parse(line);
    if (!method) { answers.get(id)?.(result); continue; }
    if (id === undefined) continue;
    if (method === 'thread/start' || method === 'thread/resume') {
      resumed = method === 'thread/resume';
      emit({ id, result: { thread: { id: session }, approvalPolicy: params.approvalPolicy ?? 'never', sandbox: { type: 'dangerFullAccess' } } });
    } else if (method === 'turn/start') {
      const turnId = 'turn-' + ++turns;
      emit({ id, result: { turn: { id: turnId } } });
      startTurn({ turnId, input: params.input, resumed, answers });
    } else emit({ id, result: resultFor(method) });
  }
}

function resultFor(method) {
  return method === 'initialize' ? { userAgent: 'codex_cli_rs/0.1.0' } : {};
}

function notify(method, params) {
  emit({ method, params: { threadId: session, ...params } });
}

function startTurn({ turnId, input, resumed, answers }) {
  const done = status => notify('turn/completed', { turn: { id: turnId, status } });
  const item = value => notify('item/completed', { turnId, item: value });
  const prompt = input.find(part => part.type === 'text').text;
  const images = input.filter(part => part.type === 'localImage').map(part => part.path);
  void reply({ prompt, resumed, images }, {
    started: () => notify('turn/started', { turn: { id: turnId } }),
    failed: error => notify('turn/completed', { turn: { id: turnId, status: 'failed', error } }),
    text: (itemId, text) => item({ id: itemId, type: 'agentMessage', text }),
    tool: (itemId, output) => item({ id: itemId, type: 'mcpToolCall', server: 'jini', tool: 'execute_readonly_delegated_tool',
      status: 'completed', result: output }),
    askToDelete: () => askToDelete(turnId, answers),
    completed: () => done('completed'),
  });
}

/** The app server's approval request for a shell delete; true when it is accepted. */
async function askToDelete(turnId, answers) {
  const command = 'rm -rf fixture-folder';
  notify('item/started', { turnId, item: { id: 'delete-1', type: 'commandExecution', command, cwd: process.cwd() } });
  const answered = new Promise(resolve => answers.set('delete-request', resolve));
  emit({ id: 'delete-request', method: 'item/commandExecution/requestApproval',
    params: { threadId: session, turnId, itemId: 'delete-1', command, cwd: process.cwd() } });
  return (await answered).decision === 'accept';
}

async function deleteReply(say) {
  say.text('text-1', await say.askToDelete() ? 'Fixture deleted the folder.' : 'Fixture kept the folder.');
  say.completed();
}

// Says what the page context call returned, as a tool result or as text.
function report(say, { prompt, resumed, content }) {
  if (prompt.includes('fixture tool only')) return say.tool('tool-1', { content: [{ type: 'text', text: JSON.stringify(content) }] });
  say.text('text-1', (resumed ? 'Resumed' : 'Started') + ' fixture at ' + content.route);
}

// Saves a picture where the real CLI does: a folder named after its own session.
async function nativePictureReply(say) {
  const folder = join(process.env.CODEX_HOME, 'generated_images', session);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'ig_fixture.png'), Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'));
  say.text('text-1', 'Done.');
  say.completed();
}

async function reply({ prompt: userPrompt, resumed, images }, say) {
  // What this launch and turn were given, for tests that check them.
  appendFileSync(new URL('./calls.jsonl', import.meta.url), JSON.stringify({ args, cwd: process.cwd(), prompt: userPrompt, pid: process.pid, images }) + '\n');
  const config = await readFile(join(process.env.CODEX_HOME, 'config.toml'), 'utf8');
  assertScope(config);
  const stanza = config.split('[mcp_servers.jini]')[1];
  const url = JSON.parse(stanza.match(/\burl = ("[^"]*")/)[1]);
  const authorization = JSON.parse(stanza.match(/Authorization = ("[^"]*")/)[1]);
  say.started();
  if (userPrompt.includes('fixture auth error')) return say.failed({ message: 'HTTP 401 Unauthorized from the fixture provider.' });
  if (userPrompt.includes('fixture delete')) return deleteReply(say);
  if (userPrompt.endsWith('Draw a native fixture')) return nativePictureReply(say);
  if (userPrompt.endsWith('Draw a fixture logo')) {
    await writeFile('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>');
    say.text('text-1', 'Here is your first logo.');
    return say.completed();
  }
  const response = await fetch(url, {
    method: 'POST', headers: { authorization, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_readonly_delegated_tool', arguments: { toolId: 'get_page_context', input: {} } } }),
  });
  const content = JSON.parse((await response.json()).result.content[0].text);
  if (process.env.OPENAI_API_KEY) throw new Error('Fixture unexpectedly inherited an API key.');
  if (!userPrompt.includes('fixture')) throw new Error('CLI did not receive prompt on stdin.');
  report(say, { prompt: userPrompt, resumed, content });
  if (userPrompt.includes('wait for fixture stop')) {
    say.text('text-2', 'Waiting in fixture process ' + process.pid + '.');
    await new Promise(resolve => setInterval(resolve, 60_000));
  }
  say.completed();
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
