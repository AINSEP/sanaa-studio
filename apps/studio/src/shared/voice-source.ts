import { useEffect, useState } from 'react';
import { createPcmVoiceSource } from '@jini-ai/voice/browser';
import type { StudioApi } from './api.js';
import { createStudioSpeechBridge } from './assistant-speech.js';

type Source = ReturnType<typeof createPcmVoiceSource>;

/** The microphone source once the server says transcription is available. */
export function useVoiceSource(api: Pick<StudioApi, 'request'>, invalidTranscript: string) {
  const [source, setSource] = useState<Source>();
  useEffect(() => {
    const abort = new AbortController();
    const candidate = createPcmVoiceSource(createStudioSpeechBridge({ api, signal: abort.signal, invalidTranscript }));
    void candidate.isAvailable().then(status => {
      if (status.available && !abort.signal.aborted) setSource(candidate);
    }).catch(() => undefined);
    // The aborted source can no longer transcribe, so it must not stay on screen.
    return () => { abort.abort(); setSource(undefined); };
  }, [api, invalidTranscript]);
  return source;
}
