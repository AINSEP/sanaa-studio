// Deliberately scripted OpenCode CLI wire fixture. It never calls any model API.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

// Studio's OpenCode turns arrive as ACP sessions: one JSON-RPC message per line on stdin and stdout.
if (process.argv[2] !== 'acp') throw new Error('The fixture was not asked for an ACP session.');

const keyed = process.env.OPENAI_API_KEY;
const fixtureModel = keyed ? 'openai/gpt-6.2' : 'subq/subq-savant-1.4';
const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}');
const answers = new Map();
let model = 'example/other-model';
let sessionId = 'ses_fixture';
let resumed = false;

createInterface({ input: process.stdin }).on('line', line => { receive(JSON.parse(line)).catch(fail); })
  .on('close', () => process.exit(0));

function send(message) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n'); }
// The reason also goes into the reply, which a failing test prints.
function fail(error) {
  const text = 'Scripted CLI failed: ' + error.message + (error.cause ? ' (' + error.cause.message + ')' : '');
  send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
  process.stderr.write(error.stack + '\n', () => process.exit(1));
}

async function receive({ id, method, params, result }) {
  if (!method) return answers.get(id)?.(result);
  if (method === 'initialize') return send({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
  if (method === 'session/new' || method === 'session/load') {
    resumed = method === 'session/load';
    sessionId = params.sessionId ?? sessionId;
    await loadPlugins();
    return send({ id, result: { sessionId, configOptions: configOptions() } });
  }
  if (method === 'session/set_config_option') {
    if (params.configId === 'model') model = params.value;
    return send({ id, result: { configOptions: configOptions() } });
  }
  if (method === 'session/prompt') return send({ id, result: await reply(params.prompt) });
}

function configOptions() {
  const options = ['example/other-model', fixtureModel].map(value => ({ value, name: value }));
  return [{ id: 'model', category: 'model', type: 'select', currentValue: model, options }];
}

async function loadPlugins() {
  // Without Jini's plugin a delete would run with no approval card.
  const entry = config.plugin?.find(plugin => plugin.endsWith('/delete-plugin.mjs'));
  if (!entry) throw new Error('The delete approval hook is missing.');
  const hooks = await (await import(entry)).default({ directory: process.cwd() });
  await hooks.config?.(config);
}

async function reply(prompt) {
  if (process.env.ANTHROPIC_API_KEY) throw new Error("Unrelated credential received.");
  if (keyed === "fake-rejected-key") throw new Error("401 Unauthorized invalid API key " + keyed);
  if (keyed && keyed !== "fake-studio-test-value-only") throw new Error("Unexpected credential.");
  if (!JSON.stringify(prompt).includes('fixture')) throw new Error('CLI did not receive the prompt.');
  if (model !== fixtureModel) throw new Error('CLI did not receive the pinned model.');
  await assertDirectories();
  const { url, authorization } = mcp(config);
  if (process.env.SUBQ_API_KEY) throw new Error('Fixture unexpectedly inherited an API key.');
  await assertToolAllowed();
  const content = await callTool(url, authorization);
  const text = (resumed ? 'Resumed' : 'Started') + ' fixture at ' + content.route + ' with ' + model + (keyed ?? '');
  send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });
  resumed = true;
  return { stopReason: 'end_turn', usage: { inputTokens: 3, outputTokens: 7 } };
}

// A Full access turn lets the CLI's own tools run without asking the person.
async function assertToolAllowed() {
  const id = 'permission-' + (answers.size + 1);
  const answer = new Promise(resolve => answers.set(id, resolve));
  send({ id, method: 'session/request_permission', params: { sessionId,
    toolCall: { toolCallId: 'call_fixture', title: 'read', kind: 'read' },
    options: [{ optionId: 'allow', kind: 'allow_once', name: 'Allow' }, { optionId: 'reject', kind: 'reject_once', name: 'Reject' }] } });
  const { outcome } = await answer;
  if (outcome?.optionId !== 'allow') throw new Error('The CLI was not allowed to run its own tool.');
}

async function assertDirectories() {
  const marker = join(dirname(process.argv[1]), 'xdg-expectation.json');
  const raw = await readFile(marker, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (raw === undefined) return;
  const expected = JSON.parse(raw);
  for (const name of ['XDG_DATA_HOME', 'XDG_CONFIG_HOME']) {
    if (process.env[name] !== expected[name]) throw new Error('The CLI did not inherit ' + name + '.');
  }
}

async function callTool(url, authorization) {
  const response = await fetch(url, {
    method: 'POST', headers: { authorization, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_readonly_delegated_tool', arguments: { toolId: 'get_page_context', input: {} } } }),
  });
  return JSON.parse((await response.json()).result.content[0].text);
}

function mcp(config) {
  const found = find(config);
  if (!found) throw new Error('OPENCODE_CONFIG_CONTENT did not carry the Studio MCP server.');
  return found;
}
function find(node) {
  if (!node || typeof node !== 'object') return undefined;
  if (typeof node.url === 'string') {
    const headers = node.headers ?? {};
    const authorization = headers.Authorization ?? headers.authorization;
    if (authorization) return { url: node.url, authorization };
  }
  for (const child of Object.values(node)) {
    const found = find(child);
    if (found) return found;
  }
  return undefined;
}
