import { useEffect, useId, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { studioSettings, type SettingsPatch, type StudioSettings } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';

/**
 * The owner's privacy settings. They live on the server, which reads them each time it files an edited image, so the
 * page loads them, disables both controls while a change is saving, and goes back to the
 * last saved value if the change fails. The session's notice shows the failure.
 */
export function usePrivacySettings(session: Pick<Session, 'api' | 'invoke'>) {
  const { api, invoke } = session;
  const [settings, setSettings] = useState<StudioSettings>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void api.invoke('studio.settings.get', {}).then(result => {
      if (!active) return;
      const loaded = studioSettings.safeParse(result.ok ? result.value : undefined).data;
      setSettings(loaded);
      setFailed(!loaded);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [api]);
  return {
    settings, saving, failed,
    async save(patch: SettingsPatch) {
      const saved = settings;
      setSaving(true);
      setSettings(current => current && { ...current, ...patch });
      setSettings(await savePrivacyPatch({ patch, saved, invoke }));
      setSaving(false);
    },
  };
}

export async function savePrivacyPatch({ patch, saved, invoke }: { patch: SettingsPatch; saved?: StudioSettings; invoke: Session['invoke'] }) {
  try {
    return studioSettings.safeParse(await invoke('studio.settings.set', patch)).data ?? saved;
  } catch { return saved; }
}

export function PrivacySettings({ model, useTHook = useT }: { useTHook?: typeof useT; model: ReturnType<typeof usePrivacySettings> }) {
  const t = useTHook();
  const help = useId();
  const stripHelp = useId();
  const { settings, saving, failed } = model;
  if (failed) return <p role="status">{t('Studio could not load your privacy settings.')}</p>;
  if (!settings) return <p role="status">{t('Loading privacy settings…')}</p>;
  return <section className="settings-group" aria-label={t('Privacy')}>
    <label className="settings-toggle">
      <input type="checkbox" checked={!settings.keepLocation} disabled={saving} aria-describedby={help}
        onChange={event => model.save({ keepLocation: !event.currentTarget.checked })}/>
      <span>{t('Remove location data from edited photos')}</span>
    </label>
    <p id={help} className="muted">{t('Strips GPS coordinates, place names and camera maker notes when saving edited copies to your Library. Capture date, camera settings and colour profile are kept.')}</p>
    <label className="settings-toggle">
      <input type="checkbox" checked={settings.stripMetadata} disabled={saving} aria-describedby={stripHelp}
        onChange={event => model.save({ stripMetadata: event.currentTarget.checked })}/>
      <span>{t('Strip private metadata from saved files')}</span>
    </label>
    <p id={stripHelp} className="muted">{t('Removes document metadata, audio tags and scripts from files saved by modules. Files Sanaa cannot clean are still saved, with a notice. Photo location follows the setting above.')}</p>
  </section>;
}
