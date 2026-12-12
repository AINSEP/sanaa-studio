// Deliberately scripted OpenCode CLI wire fixture. It never calls any model API.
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
  const { url, authorization } = mcp(JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}'));
  if (process.env.SUBQ_API_KEY) throw new Error('Fixture unexpectedly inherited an API key.');
  const content = await callTool(url, authorization);
  const sessionID = session ?? 'ses_fixture';
  // OpenCode opens each turn with step_start carrying its session, and reports provider and model separately.
  emit({ type: 'step_start', sessionID, part: { type: 'step-start' } });
  emit({ type: 'message.updated', properties: { info: { id: 'msg_fixture', sessionID, role: 'assistant', providerID: 'subq', modelID: model.slice('subq/'.length) } } });
  emit({ type: 'text', sessionID, part: { type: 'text', text: (session ? 'Resumed' : 'Started') + ' fixture at ' + content.route + ' with ' + model } });
  emit({ type: 'step_finish', sessionID, part: { type: 'step-finish', reason: 'stop', tokens: { input: 3, output: 7 } } });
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
