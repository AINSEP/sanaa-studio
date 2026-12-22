// The model's only door into a chat: node seat.mjs | node seat.mjs tool NAME < input.json | node seat.mjs say < reply.txt
// Standalone on purpose: it is copied alone into a temp folder and knows nothing but the files beside it.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { text } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const folder = dirname(self);
const at = name => join(folder, name);
const command = 'node ' + self;
const print = value => process.stdout.write(value + '\n');
const readItem = number => existsSync(at('in-' + number + '.json')) ? JSON.parse(readFileSync(at('in-' + number + '.json'), 'utf8')) : undefined;
const seen = () => existsSync(at('cursor')) ? Number(readFileSync(at('cursor'), 'utf8')) : 0;
const awaitsReply = number => ['turn', 'results'].includes(readItem(number)?.type) && !existsSync(at('reply-' + number + '.json'));
const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' };

function save(name, value) {
  writeFileSync(at(name + '.tmp'), value);
  renameSync(at(name + '.tmp'), at(name));
}

function block(value, label) {
  if (value.type === 'text') return value.text;
  if (value.type !== 'image') return JSON.stringify(value);
  const path = at('image-' + label + '.' + (extensions[value.mimeType] ?? 'bin'));
  writeFileSync(path, Buffer.from(value.data, 'base64'));
  return '[image saved to ' + path + ']';
}

function result({ name, content }, number) {
  const body = Array.isArray(content?.content)
    ? content.content.map((value, index) => block(value, number + '-' + index)).join('\n')
    : JSON.stringify(content, null, 2);
  return '=== Result of ' + name + (content?.isError ? ' (isError: the call failed)' : '') + ' ===\n' + body;
}

const tool = ({ name, id, description, inputSchema }) => '--- ' + (name ?? id) + ' ---\n' + description + '\nInput schema: ' + JSON.stringify(inputSchema);

function turn({ system, user, tools }) {
  const opening = system === undefined ? [] : [
    '=== System ===', system, '=== Tools ===', ...tools.map(tool),
    '=== How to answer ===',
    'Call a tool (JSON arguments on stdin): ' + command + ' tool NAME',
    'Reply to the user (your reply on stdin, ends your turn): ' + command + ' say',
    'Wait again: ' + command,
  ];
  return [...opening, '=== User ===', user].join('\n');
}

const views = {
  turn,
  results: (item, number) => item.results.map(value => result(value, number)).join('\n'),
  ended: item => 'The last turn ended early: ' + item.reason,
  over: () => 'CONVERSATION OVER',
};

function show(number) {
  const item = readItem(number);
  print(views[item.type](item, number));
  save('cursor', String(number));
  return item.type;
}

/** Prints the next new item, waiting up to 100 s. A turn that ended early is followed by what comes after it. */
async function wait(still) {
  if (readItem(seen())?.type === 'over') return void show(seen());
  const deadline = Date.now() + 100_000;
  while (Date.now() < deadline) {
    const next = seen() + 1;
    if (readItem(next) && show(next) !== 'ended') return;
    await delay(200);
  }
  print(still);
}

async function toolReply(name) {
  if (!name) return { problem: 'Name the tool: ' + command + ' tool NAME' };
  let input;
  try { input = JSON.parse((await text(process.stdin)).trim() || '{}'); }
  catch (error) { return { problem: 'Not sent. The arguments are not valid JSON: ' + error.message }; }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { problem: 'Not sent. The arguments must be a JSON object.' };
  return { reply: { toolCalls: [{ name, input }] } };
}

async function sayReply() {
  const reply = (await text(process.stdin)).trim();
  return reply ? { reply: { text: reply } } : { problem: 'Not sent. The reply is empty.' };
}

async function submit({ reply, problem }) {
  if (problem) {
    process.exitCode = 1;
    return print(problem);
  }
  const current = seen();
  const late = readItem(current + 1);
  if (late || !awaitsReply(current)) print('Not sent: nothing was waiting for it.');
  else save('reply-' + current + '.json', JSON.stringify(reply));
  await wait('Sent. Still waiting. Run: ' + command);
}

async function next() {
  // Nothing new can arrive while the model owes a reply, so show what it has to answer again.
  if (!readItem(seen() + 1) && awaitsReply(seen())) return void show(seen());
  await wait('Still waiting. Run the same command again.');
}

const [mode, name] = process.argv.slice(2);
if (mode === 'tool') await submit(await toolReply(name));
else if (mode === 'say') await submit(await sayReply());
else if (mode === undefined) await next();
else {
  process.exitCode = 1;
  print('Usage: ' + command + ' [tool NAME | say]');
}
