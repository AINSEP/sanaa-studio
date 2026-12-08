import type { IncomingMessage, ServerResponse } from 'node:http';
import { Refusal } from '@sanaa/contracts';
import { maxRecordingBytes, type createVoice } from '../adapters/voice/local.js';
import { json, readBytes } from './io.js';

export async function voiceRoute(voice: ReturnType<typeof createVoice>, { req, res }: { req: IncomingMessage; res: ServerResponse }) {
  if (req.method === 'GET') return json(res, await voice.status());
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'GET, POST' }).end(); return; }
  if (req.headers['content-type'] !== 'audio/wav') throw new Refusal('invalid_input', 'Send an audio/wav recording.');
  return json(res, await voice.transcribe(() => recording(req)));
}

async function recording(req: IncomingMessage) {
  const timer = setTimeout(() => req.destroy(), 5000);
  try { return await readBytes(req, maxRecordingBytes); }
  finally { clearTimeout(timer); }
}
