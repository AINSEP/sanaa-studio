import { useT } from '@jini-ai/ui';
import { PushToTalkMicButton } from '@jini-ai/voice/react';
// Loaded only in a browser, so Node tests can render the chat.
if (typeof document !== 'undefined') void import('@jini-ai/voice/react/styles.css');
import type { StudioApi } from './api.js';
import { useVoiceSource } from './voice-source.js';

export function AssistantVoice({ api, onTranscript }: { api: StudioApi; onTranscript(text: string): void }) {
  const t = useT();
  const source = useVoiceSource(api, t('Studio received an invalid transcript. Try recording again.'));
  return source ? <PushToTalkMicButton source={source} onTranscript={onTranscript} appName={t('Sanaa Studio')} useTHook={useT}/> : null;
}
