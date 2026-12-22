import { RemixIcon, useT } from '@jini-ai/ui';
import type { CSSProperties, ReactNode } from 'react';
import { ControlsOutlet } from './page-slots.js';

/**
 * The right-hand column: the chat and the page's controls, one of them showing. The chat always sits first here, so it
 * is never remounted. `place` lines the column up with an editor's own column.
 */
export function RightColumn({ side, chat, close, place }: {
  side: 'ai' | 'controls'; chat: ReactNode; close(): void; place?: { top: number; bottom?: number };
}) {
  const t = useT();
  return <div className="studio-column" style={place && columnStyle(place)}>
    {chat}
    <div className="studio-controls" hidden={side !== 'controls'}>
      <div className="studio-controls-head">
        <h2>{t('Controls')}</h2>
        <button type="button" className="studio-menu-button studio-menu-icon studio-column-close" aria-label={t('Close controls')} title={t('Close controls')}
          onClick={close}><RemixIcon name="close-line" size={15}/></button>
      </div>
      <ControlsOutlet/>
    </div>
  </div>;
}

function columnStyle({ top, bottom = 0 }: { top: number; bottom?: number }) {
  return { '--studio-column-top': top + 'px', '--studio-column-bottom': bottom + 'px' } as CSSProperties;
}
