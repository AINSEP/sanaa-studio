import { useState, type ComponentProps, type CSSProperties } from 'react';
import { useT } from '@jini-ai/ui';
import type { Assistant } from './assistant.js';
import { lazyView } from './lazy-view.js';

const AssistantView = lazyView('Assistant', () => import('./assistant.js').then(view => ({ default: view.Assistant })), 'Loading Studio chat…');

/** A place over an editor page's right-hand column, below the editor's own bars. */
type Column = { width: number; top: number; bottom?: number };

export function AssistantSurface({ column, ...props }: ComponentProps<typeof Assistant> & { column?: Column }) {
  const t = useT();
  const { visible, expanded } = props;
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  // Keep chat mounted once opened so closing the dock or moving it to the page preserves the active turn.
  return <div id="studio-assistant" className="studio-chat-dock studio-assistant" hidden={!visible}
    data-placement={placement(expanded, column)} style={column && { '--studio-editor-panel': column.width + 'px', '--studio-editor-top': column.top + 'px', '--studio-editor-bottom': (column.bottom ?? 0) + 'px' } as CSSProperties}
    role={expanded ? 'main' : 'complementary'} aria-label={t('Assistant')}>
    {(visible || opened) && <AssistantView {...props}/>}
  </div>;
}

function placement(expanded: boolean | undefined, column: Column | undefined) {
  if (expanded) return 'page';
  return column ? 'editor' : 'dock';
}
