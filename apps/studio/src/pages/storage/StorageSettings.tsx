import { Button } from '@jini-ai/ui-kit/react';
import { useT } from '@jini-ai/ui';
import { useEffect, useState } from 'react';
import { mediaCacheClearResult, mediaCacheKind, mediaCacheStatus, type MediaCacheKind } from '@sanaa/contracts';
import type { z } from 'zod';
import type { Session } from '../../shared/hooks.js';

const labels: Record<MediaCacheKind, string> = {
  proxies: 'Proxies',
  thumbnails: 'Thumbnails',
  waveforms: 'Waveforms',
  transcodes: 'Transcode intermediates',
  previews: 'Previews',
};
const byteFormat = new Intl.NumberFormat(undefined, { style: 'unit', unit: 'byte', unitDisplay: 'short' });

function useMediaStorage({ api, invoke }: Pick<Session, 'api' | 'invoke'>) {
  const [status, setStatus] = useState<z.infer<typeof mediaCacheStatus> | null>();
  const [clearing, setClearing] = useState(false);
  const [skipped, setSkipped] = useState(0);
  useEffect(() => {
    let active = true;
    void api.invoke('media.cache.status', {}).then(result => {
      if (active) setStatus(mediaCacheStatus.safeParse(result.ok ? result.value : undefined).data ?? null);
    }).catch(() => { if (active) setStatus(null); });
    return () => { active = false; };
  }, [api]);
  return {
    status, clearing, skipped,
    async clear() {
      setClearing(true);
      setSkipped(0);
      try {
        const { data } = mediaCacheClearResult.safeParse(await invoke('media.cache.clear', { kind: 'all' }));
        if (data) {
          setStatus(data.status);
          setSkipped(data.skipped.length);
        }
      } finally { setClearing(false); }
    },
  };
}

export function StorageSettings({ session, useTHook = useT }: { session: Pick<Session, 'api' | 'invoke'>; useTHook?: typeof useT }) {
  const t = useTHook();
  const { status, clearing, skipped, clear } = useMediaStorage(session);
  if (status === null) return <p role="status">{t('Studio could not read the media cache.')}</p>;
  if (!status) return <p role="status">{t('Reading the media cache…')}</p>;
  return <section className="settings-group" aria-label={t('Storage')}>
    <h2>{t('Media cache')}</h2>
    <dl>
      {mediaCacheKind.options.map(kind => <div key={kind}><dt>{t(labels[kind])}</dt><dd>{byteFormat.format(status.bytesByKind[kind])}</dd></div>)}
      <div><dt>{t('Total cached')}</dt><dd>{byteFormat.format(status.totalBytes)}</dd></div>
    </dl>
    <Button variant="secondary" agentHandle="storage-clear-cache" disabled={clearing || status.totalBytes === 0} onPress={clear}>
      {clearing ? t('Clearing media cache…') : t('Clear media cache')}
    </Button>
    {skipped > 0 && <p role="status">{t('Cache files still in use')} ({skipped})</p>}
  </section>;
}
