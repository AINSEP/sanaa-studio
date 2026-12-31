import { useEffect, useState } from 'react';
import type { VoiceInputSource } from '@jini-ai/voice';
import { createOnDeviceWebSpeechVoiceSource, createPcmVoiceSource, type OnDeviceVoiceSource } from '@jini-ai/voice/browser';
import type { StudioApi } from './api.js';
import { createStudioSpeechBridge } from './assistant-speech.js';

/** One for the page: it waits for the first click or key press to install the browser's language pack. */
let browserSpeech: OnDeviceVoiceSource | undefined;

/** The microphone source once the browser or the server can write down what is said. */
export function useVoiceSource(api: Pick<StudioApi, 'request'>, invalidTranscript: string) {
  const [source, setSource] = useState<VoiceInputSource>();
  useEffect(() => {
    const abort = new AbortController();
    const studio = createPcmVoiceSource(createStudioSpeechBridge({ api, signal: abort.signal, invalidTranscript }));
    // The desktop app keeps Studio's recognizer.
    const live = 'sanaa' in globalThis ? undefined : browserSpeech ??= createOnDeviceWebSpeechVoiceSource();
    const candidate = live ? liveFirst(live, studio) : studio;
    const offer = () => void candidate.isAvailable().then(status => {
      if (status.available && !abort.signal.aborted) setSource(candidate);
    }).catch(() => undefined);
    offer();
    // Where Studio has no recognizer, the microphone appears once the language pack is installed.
    const unwatch = live?.readiness.subscribe(state => { if (state.status === 'ready') offer(); });
    // The aborted source can no longer transcribe, so it must not stay on screen.
    return () => { abort.abort(); unwatch?.(); setSource(undefined); };
  }, [api, invalidTranscript]);
  return source;
}

/**
 * The browser's on-device speech shows words while Space is held. Studio's recognizer takes the recordings in a browser
 * that has none, or that has not installed its language pack yet.
 */
function liveFirst(live: OnDeviceVoiceSource, studio: VoiceInputSource): VoiceInputSource {
  return {
    async isAvailable() {
      const status = await live.isAvailable();
      return status.available ? status : studio.isAvailable();
    },
    createCapture: () => (live.readiness.getState().status === 'ready' ? live : studio).createCapture(),
  };
}
