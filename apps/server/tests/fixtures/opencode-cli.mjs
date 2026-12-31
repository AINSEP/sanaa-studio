// Deliberately scripted OpenCode CLI wire fixture. It never calls any model API.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);

await reply();

function value(flags) {
  for (const arg of args) for (const flag of flags) {
    if (arg === flag) return args[args.indexOf(arg) + 1];
    if (arg.startsWith(flag + '=')) return arg.slice(flag.length + 1);
  }
  return undefined;
}
function emit(event) { process.stdout.write(JSON.stringify(event) + '\n'); }

async function reply() {
  const model = value(['-m', '--model']);
  const session = value(['-s', '--session']);
  const prompt = await readPrompt();
  if (!prompt.includes('fixture')) throw new Error('CLI did not receive the prompt on stdin.');
  if (model !== 'subq/subq-savant-1.4') throw new Error('CLI did not receive the pinned model.');
  if (!args.includes('--auto')) throw new Error('The supported non-interactive permission flag is missing.');
  await assertDirectories();
  const config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}');
  // Without Jini's plugin a delete would run with no approval card.
  if (!config.plugin?.some(entry => entry.endsWith('/delete-plugin.mjs'))) throw new Error('The delete approval hook is missing.');
  const { url, authorization } = mcp(config);
  if (process.env.SUBQ_API_KEY) throw new Error('Fixture unexpectedly inherited an API key.');
  const content = await callTool(url, authorization);
  const sessionID = session ?? 'ses_fixture';
  // OpenCode opens each turn with step_start carrying its session, and reports provider and model separately.
  emit({ type: 'step_start', sessionID, part: { type: 'step-start' } });
  emit({ type: 'message.updated', properties: { info: { id: 'msg_fixture', sessionID, role: 'assistant', providerID: 'subq', modelID: model.slice('subq/'.length) } } });
  emit({ type: 'text', sessionID, part: { type: 'text', text: (session ? 'Resumed' : 'Started') + ' fixture at ' + content.route + ' with ' + model } });
  emit({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop', tokens: { input: 3, output: 7 } } });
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
async function readPrompt() {
  let prompt = '';
  for await (const chunk of process.stdin) prompt += chunk;
  return prompt;
}
