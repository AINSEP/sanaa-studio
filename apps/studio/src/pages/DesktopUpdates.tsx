import { createAppVersionLoader, createUpdateCheck } from '@jini-ai/desktop-host/app-version';
import { useT } from '@jini-ai/ui';
import { Button, Checkbox } from '@jini-ai/ui-kit/react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { desktopUpdateOutcome, desktopUpdateStatus, type DesktopUpdateBridge } from '@sanaa/contracts';
import { useReadState, type Session } from '../shared/hooks.js';

export function desktopUpdateBridge() {
  if (typeof window === 'undefined') return;
  const bridge = (window as Window & { sanaa?: DesktopUpdateBridge }).sanaa;
  return typeof bridge?.getAppVersion === 'function' && typeof bridge.restartForUpdate === 'function' ? bridge : undefined;
}

const labels = {
  unavailable: 'Updates are unavailable for this copy of Studio.',
  ready: 'The update is ready to install.',
  'up-to-date': 'Studio is up to date.',
  downloading: 'Studio is downloading the update.',
  available: 'An update is available. Turn on automatic updates to download it.',
  error: 'Studio could not check for updates.',
} as const;

type UpdatePanel = { session: Pick<Session, 'api' | 'invoke'> & Partial<Pick<Session, 'stamp'>>; bridge: DesktopUpdateBridge };

export function DesktopUpdates({ session, bridge }: UpdatePanel) {
  const t = useT();
  const model = useDesktopUpdates(session);
  const loader = useMemo(() => createAppVersionLoader({ bridge }), [bridge]);
  useEffect(() => loader.start(), [loader]);
  const { version, error } = useSyncExternalStore(loader.subscribe, loader.getSnapshot);
  const restart = () => { void bridge.restartForUpdate().catch(model.showError); };
  return <section className="settings-group" aria-label={t('Desktop updates')}>
    <h2>{t('Desktop updates')}</h2>
    <p>{versionLabel({ version, error, t })}</p>
    <Checkbox label={t('Automatic updates')} checked={model.status?.automaticUpdates ?? false}
      disabled={!model.status || model.saving || model.checking} onCheckedChange={({ checked }) => model.save(checked)}/>
    <Button variant="secondary" disabled={model.checking || model.saving} onPress={model.checkForUpdates}>{t('Check for updates')}</Button>
    <UpdateResult checking={model.checking} label={model.label}/>
    {model.ready && <Button variant="secondary" disabled={model.saving} onPress={restart}>{t('Restart to update')}</Button>}
  </section>;
}

function versionLabel({ version, error, t }: { version: string | null; error: string | null; t: ReturnType<typeof useT> }) {
  return version ? t('Studio version {version}', { version }) : t(error ? 'Version unavailable' : 'Reading Studio version…');
}

function UpdateResult({ checking, label }: { checking: boolean; label?: typeof labels[keyof typeof labels] }) {
  const t = useT();
  const message = checking ? 'Checking for updates…' : label;
  return <p role="status">{message && t(message)}</p>;
}

function useUpdateStatus({ api, stamp = 0 }: UpdatePanel['session']) {
  const [pollStamp, tick] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => tick(pollStamp + 1), 5_000);
    return () => window.clearTimeout(timer);
  }, [pollStamp]);
  return useReadState({ api, stamp, pollStamp, id: 'settings.desktop_updates.get', args: '{}', schema: desktopUpdateStatus });
}

function useDesktopUpdates(session: UpdatePanel['session']) {
  const { invoke } = session;
  const { value: status, error } = useUpdateStatus(session);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<keyof typeof labels>();
  const showError = () => setResult('error');
  const check = useMemo(() => createUpdateCheck({
    bridge: { checkForUpdates: async () => {
      const value = desktopUpdateOutcome.parse(await invoke('settings.desktop_updates.check', {}));
      setResult(value.kind);
    } },
    onDone: () => undefined, report: () => setResult('error'),
  }), [invoke]);
  const { checking } = useSyncExternalStore(check.subscribe, check.getSnapshot);
  const save = async (automaticUpdates: boolean) => {
    setSaving(true);
    try {
      desktopUpdateStatus.parse(await invoke('settings.desktop_updates.set', { automaticUpdates }));
      setResult(undefined);
    } catch { showError(); }
    finally { setSaving(false); }
  };
  const ready = status?.ready ?? result === 'ready';
  const message = ready ? 'ready' : result ?? (error ? 'error' : undefined);
  return { status, saving, checking, save, checkForUpdates: check.checkForUpdates, showError, ready, label: message && labels[message] };
}
