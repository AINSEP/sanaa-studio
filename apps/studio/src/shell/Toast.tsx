import { RemixIcon, useT } from '@jini-ai/ui';
import type { Session } from '../shared/hooks.js';

/** The latest notice, floating over the work area so it never pushes the page. A failure stays until dismissed. */
export function Toast({ session }: { session: Pick<Session, 'notice' | 'succeeded' | 'setNotice'> }) {
  const t = useT();
  const { notice, succeeded } = session;
  if (!notice) return null;
  return <div className="studio-toast" data-succeeded={succeeded} role={succeeded ? 'status' : 'alert'}>
    <span>{notice}</span>
    {!succeeded && <button type="button" className="studio-menu-button studio-menu-icon" aria-label={t('Dismiss')} title={t('Dismiss')}
      onClick={() => session.setNotice('')}><RemixIcon name="close-line" size={15}/></button>}
  </div>;
}
