import { Buffer as BrowserBuffer } from 'buffer';
import type { SpeechBridge } from '@jini-ai/voice';
import { VoiceCaptureError } from '@jini-ai/voice/browser';
import { encodeMonoWav } from '@jini-ai/voice/desktop';
import { z } from 'zod';
import { studioResponseFailure, type StudioApi } from './api.js';

const transcript = z.object({ text: z.string() });
/** Jini's microphone capture stops by itself at 60 seconds, so no longer recording can reach here. */
const maxRecordingSeconds = 60;

export function createStudioSpeechBridge({ api, signal, invalidTranscript }: {
  api: Pick<StudioApi, 'request'>;
  signal: AbortSignal;
  invalidTranscript: string;
}): SpeechBridge {
  return {
    async isAvailable() {
      const permission = await navigator.permissions?.query({ name: 'microphone' as PermissionName }).catch(() => undefined);
      if (permission?.state === 'denied') return { available: false };
      const reply = await api.request('/api/voice', { signal });
      if (!reply.ok) return { available: false };
      const status = await reply.json().catch(() => undefined) as { available?: unknown } | undefined;
      return { available: status?.available === true };
    },
    async transcribe({ samples, sampleRate }) {
      if (samples.length > sampleRate * maxRecordingSeconds) throw new VoiceCaptureError('recording-too-large');
      if (typeof globalThis.Buffer === 'undefined') Reflect.set(globalThis, 'Buffer', BrowserBuffer);
      const wav = encodeMonoWav({ samples: Float32Array.from(samples), sampleRate });
      const reply = await api.request('/api/voice', {
        method: 'POST', headers: { 'content-type': 'audio/wav' }, body: Uint8Array.from(wav), signal,
      });
      const value = await readVoiceReply(reply, signal);
      if (!reply.ok) throw studioResponseFailure(value) ?? Object.assign(
        new Error(`The transcription request failed (HTTP ${reply.status}). Try recording again.`),
        { code: 'voice_http_error', status: reply.status },
      );
      const result = transcript.safeParse(value);
      if (!result.success) throw Object.assign(new Error(invalidTranscript), { code: 'voice_invalid_response' });
      return { text: result.data.text, elapsedMs: 0 };
    },
  };
}

async function readVoiceReply(reply: Response, signal: AbortSignal): Promise<unknown> {
  try { return await reply.json(); }
  catch (error) { if (signal.aborted) throw error; return undefined; }
}
