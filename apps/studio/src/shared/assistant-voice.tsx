import { useEffect, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { createPcmVoiceSource } from '@jini-ai/voice/browser';
import { PushToTalkMicButton } from '@jini-ai/voice/react';
import '@jini-ai/voice/react/styles.css';
import type { StudioApi } from './api.js';
import { createStudioSpeechBridge } from './assistant-speech.js';

type Source = ReturnType<typeof createPcmVoiceSource>;

export function AssistantVoice({ api, onTranscript }: { api: StudioApi; onTranscript(text: string): void }) {
  const t = useT();
  const [source, setSource] = useState<Source>();
  useEffect(() => {
    const abort = new AbortController();
    const candidate = createPcmVoiceSource(createStudioSpeechBridge({
      api, signal: abort.signal,
      invalidTranscript: t('Studio received an invalid transcript. Try recording again.'),
    }));
    void candidate.isAvailable().then(status => {
      if (status.available && !abort.signal.aborted) setSource(candidate);
    }).catch(() => undefined);
    return () => abort.abort();
  }, [api, t]);
  return source ? <PushToTalkMicButton source={source} onTranscript={onTranscript} appName={t('Sanaa Studio')} useTHook={useT}/> : null;
}
