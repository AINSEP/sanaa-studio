import { useState, type ComponentProps } from 'react';
import { useT } from '@jini-ai/ui';
import type { Assistant } from './assistant.js';
import { lazyView } from './lazy-view.js';

const AssistantView = lazyView('Assistant', () => import('./assistant.js').then(view => ({ default: view.Assistant })), 'Loading Studio chat…');

export function AssistantSurface(props: ComponentProps<typeof Assistant>) {
  const t = useT();
  const { visible, expanded } = props;
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  // Keep chat mounted once opened so closing the dock or moving it to the page preserves the active turn.
  return <div id="studio-assistant" className="studio-chat-dock studio-assistant" hidden={!visible}
    data-placement={expanded ? 'page' : 'dock'} role={expanded ? 'main' : 'complementary'} aria-label={t('Assistant')}>
    {(visible || opened) && <AssistantView {...props}/>}
  </div>;
}
