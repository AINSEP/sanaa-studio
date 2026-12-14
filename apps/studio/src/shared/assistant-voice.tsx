import { useEffect, useState } from 'react';
import { Buffer as BrowserBuffer } from 'buffer';
import { useT } from '@jini-ai/ui';
import { createPcmVoiceSource } from '@jini-ai/voice/browser';
import { encodeMonoWav } from '@jini-ai/voice/desktop';
import { PushToTalkMicButton } from '@jini-ai/voice/react';
import '@jini-ai/voice/react/styles.css';
import type { StudioApi } from './api.js';

type Source = ReturnType<typeof createPcmVoiceSource>;

export function AssistantVoice({ api, onTranscript }: { api: StudioApi; onTranscript(text: string): void }) {
  const t = useT();
  const [source, setSource] = useState<Source>();
  useEffect(() => {
    const abort = new AbortController();
    const candidate = voiceSource({ api, signal: abort.signal, unavailable: t('On-device speech recognition is unavailable.') });
    void candidate.isAvailable().then(status => {
      if (status.available && !abort.signal.aborted) setSource(candidate);
    }).catch(() => undefined);
    return () => abort.abort();
  }, [api, t]);
  return source ? <PushToTalkMicButton source={source} onTranscript={onTranscript} appName={t('Sanaa Studio')} useTHook={useT}/> : null;
}

function voiceSource({ api, signal, unavailable }: { api: StudioApi; signal: AbortSignal; unavailable: string }) {
  return createPcmVoiceSource({
    async isAvailable() {
      const permission = await navigator.permissions?.query({ name: 'microphone' as PermissionName }).catch(() => undefined);
      if (permission?.state === 'denied') return { available: false };
      const reply = await api.request('/api/voice', { signal });
      if (!reply.ok) return { available: false };
      const status = await reply.json().catch(() => undefined) as { available?: unknown } | undefined;
      return { available: status?.available === true };
    },
    async transcribe({ samples, sampleRate }) {
      if (samples.length > sampleRate * 12) throw new Error(unavailable);
      if (typeof globalThis.Buffer === 'undefined') Reflect.set(globalThis, 'Buffer', BrowserBuffer);
      const wav = encodeMonoWav({ samples: Float32Array.from(samples), sampleRate });
      const reply = await api.request('/api/voice', {
        method: 'POST', headers: { 'content-type': 'audio/wav' }, body: Uint8Array.from(wav), signal,
      });
      const result = await readVoiceReply(reply, signal);
      if (!reply.ok) {
        if (!result?.message) throw new Error(unavailable);
        throw new Error(result.message + (result.errorId ? ' (' + result.errorId + ')' : ''));
      }
      if (typeof result?.text !== 'string') throw new Error(unavailable);
      return { text: result.text, elapsedMs: 0 };
    },
  });
}

type VoiceReply = { text?: unknown; message?: string; errorId?: string };

async function readVoiceReply(reply: Response, signal: AbortSignal): Promise<VoiceReply | undefined> {
  let value: unknown;
  try { value = await reply.json(); }
  catch (error) { if (signal.aborted) throw error; return undefined; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  return {
    text: record.text,
    message: typeof record.message === 'string' ? record.message : undefined,
    errorId: typeof record.errorId === 'string' ? record.errorId : undefined,
  };
}
