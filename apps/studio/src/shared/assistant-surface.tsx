import type { ComponentProps } from 'react';
import { useT } from '@jini-ai/ui';
import type { Assistant } from './assistant.js';
import { lazyView } from './lazy-view.js';

const AssistantView = lazyView('Assistant', () => import('./assistant.js').then(view => ({ default: view.Assistant })), 'Loading Studio chat…');

/** The one chat. It stays in this place from the start and is only hidden, so a turn survives any move around Studio. */
export function AssistantSurface(props: ComponentProps<typeof Assistant>) {
  const t = useT();
  return <div id="studio-assistant" className="studio-chat-dock studio-assistant" hidden={!props.visible}
    role="complementary" aria-label={t('Assistant')}>
    <AssistantView {...props}/>
  </div>;
}
