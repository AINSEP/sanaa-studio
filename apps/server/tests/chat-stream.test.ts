import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import test from 'node:test';
import { openChatStream, streamChat } from '../src/http/chat.js';

test('a shared chat stream whose page has already gone is not kept', async () => {
  const host = {} as Parameters<typeof openChatStream>[0];
  const name = randomUUID();
  const request = new IncomingMessage(new Socket());
  const gone = new ServerResponse(request);
  gone.destroy();
  openChatStream(host, gone, name);
  request.url = '/api/chat?hub=' + name;
  // A kept stream would let this send go on to start a reply.
  await assert.rejects(streamChat(host, request, new ServerResponse(request)), /chat stream has closed/);
});
