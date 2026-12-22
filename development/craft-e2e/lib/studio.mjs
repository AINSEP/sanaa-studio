import { createWriteStream } from 'node:fs';
import { readFile, rename, rm } from 'node:fs/promises';
import { basename } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { describe } from './files.mjs';
import { chatFrames } from './sse.mjs';

export function createStudio(baseUrl) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(baseUrl)) throw new Error('Studio must use a loopback URL.');
  const request = (path, init = {}) => fetch(baseUrl + path, { signal: AbortSignal.timeout(45_000), ...init, redirect: 'error' });
  const call = async (id, input = {}, approval) => {
    const response = await request('/api/tools/call', json({ id, input, approval }));
    const result = await response.json();
    if (!response.ok || !result.ok) throw refused(id, response, result);
    return result.value;
  };
  return {
    baseUrl, call,
    modules: async () => (await checked(await request('/api/modules'), 'Read module catalog')).json(),
    newConversation: () => call('chat.conversation.create'),
    async send({ input, signal, record, approve }) {
      const response = await checked(await request('/api/chat', { ...json(input), signal }), 'Send chat turn');
      return collect(response, { call, record, approve });
    },
    async stage(path) {
      const response = await request('/api/uploads?' + new URLSearchParams({ name: basename(path) }), {
        method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: await readFile(path),
      });
      return (await checked(response, 'Stage ' + basename(path))).json();
    },
    async download(id, path) {
      const response = await checked(await request('/api/assets/' + encodeURIComponent(id)), 'Download asset ' + id);
      await saveDownload(response, path);
    },
  };
}

function json(body) {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

async function checked(response, action) {
  if (response.ok) return response;
  throw refused(action, response, await response.json().catch(() => null));
}

function refused(action, response, result) {
  const detail = [result?.code, result?.message, result?.errorId].filter(Boolean).join(' ');
  return Object.assign(new Error(action + ': ' + (detail || 'HTTP ' + response.status)), { code: result?.code });
}

async function collect(response, { call, record, approve }) {
  if (!response.headers.get('content-type')?.startsWith('text/event-stream') || !response.body) {
    throw new Error('Studio did not open a chat SSE stream.');
  }
  for await (const { event, data } of chatFrames(response.body)) {
    if (event === 'end') return data.status;
    if (event === 'error') throw new Error(data.message);
    if (event === 'text') record.text += data.delta;
    if (event === 'tool') await observedTool(data, { call, record, approve });
  }
  throw new Error('Studio closed the chat stream before a terminal event.');
}

/** The runner plays the owner and answers approval cards. */
async function observedTool(frame, { call, record, approve }) {
  record.events.push(frame);
  if (frame.kind !== 'tool_use' || frame.name !== 'studio_approval') return;
  try {
    await call('chat.approval.respond', { id: frame.id, approve });
    record.approvals.push({ tool: frame.input?.tool, approved: approve });
  } catch (error) { record.errors.push({ toolUseId: frame.id, message: describe(error) }); }
}

async function saveDownload(response, path) {
  const temporary = path + '.partial';
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
