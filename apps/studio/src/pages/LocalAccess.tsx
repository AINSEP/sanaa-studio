import { Button } from '@jini-ai/ui-kit/react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { localAccessStatus, mcpCredential, type LocalAccessStatus } from '@sanaa/contracts';
import type { StudioApi } from '../shared/api.js';
import { oneAtATime } from '../shared/one-at-a-time.js';
import { pollWhileVisible } from '../shared/visible-poll.js';
import type { Session } from '../shared/hooks.js';

export function useLocalAccess({ api, stamp }: Pick<Session, 'api' | 'stamp'>) {
  const [status, setStatus] = useState<LocalAccessStatus>();
  const poll = useMemo(() => ({ api, stamp }), [api, stamp]);
  useEffect(() => {
    const stop = new AbortController();
    const refresh = oneAtATime(async () => {
      const latest = await readAccess(poll.api, stop.signal);
      // One failed poll says nothing new; keep the last answer so the page and its token stay put.
      if (!stop.signal.aborted) setStatus(previous => latest ?? previous);
    });
    void refresh();
    const stopPoll = pollWhileVisible(refresh, 2000);
    return () => { stop.abort(); stopPoll(); };
  }, [poll]);
  return status;
}

async function readAccess(api: StudioApi, signal: AbortSignal) {
  try {
    const response = await api.request('/api/local-access', { signal });
    return response.ok ? localAccessStatus.safeParse(await response.json()).data : undefined;
  } catch { return undefined; }
}

export function LocalAccess({ status, session, useTHook = useT }: {
  status?: LocalAccessStatus; session: Pick<Session, 'api' | 'invoke'>; useTHook?: typeof useT;
}) {
  const t = useTHook();
  const [saving, setSaving] = useState(false);
  if (!status) return <p role="status">{t('Checking local access…')}</p>;
  const locked = status.localAccess === 'locked';
  const requestChange = async () => {
    setSaving(true);
    try { await session.invoke('settings.local_access.set', { localAccess: locked ? 'open' : 'locked' }); }
    finally { setSaving(false); }
  };
  return <section className="settings-group local-access-settings" aria-label={t('Local access')}>
    <h2>{locked ? t('Local access locked') : t('Local access open')}</h2>
    <p className="muted">{locked ? t('Studio requires its shell cookie. External MCP clients need the current launch token.')
      : t('Apps on this machine can connect without a credential. Studio still blocks requests from other web origins.')}</p>
    {status.canManage ? <Button variant="secondary" agentHandle="local-access-change" disabled={saving} onPress={requestChange}>
      {locked ? t('Request to open local access') : t('Lock local access')}
    </Button> : <p>{t('Open the Studio launcher or use the locked-mode pairing link printed by the server.')}</p>}
    {locked && status.canManage && <McpCredential api={session.api} useTHook={useTHook}/>}
  </section>;
}

function McpCredential({ api, useTHook }: { api: StudioApi; useTHook: typeof useT }) {
  const t = useTHook();
  const [token, setToken] = useState<string>();
  useEffect(() => {
    const stop = new AbortController();
    void api.request('/api/local-access/token', { signal: stop.signal }).then(async response => {
      if (!response.ok) return;
      const value = mcpCredential.safeParse(await response.json()).data;
      if (!stop.signal.aborted) setToken(value?.token);
    }).catch(() => undefined);
    return () => stop.abort();
  }, [api]);
  return <div>
    <h3>{t('MCP bearer token')}</h3>
    {token && <code>{token}</code>}
    <p className="muted">{t('Find this launch’s token in mcp.json in the Sanaa data directory. Update your MCP client after restarting Studio.')}</p>
  </div>;
}
