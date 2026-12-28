import { Checkbox } from '@jini-ai/ui-kit/react';
import { useEffect, useId, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { useCachedLoader, useInvalidate } from '@jini-ai/ui/fetch-query';
import { studioSettings, type SettingsPatch, type StudioSettings } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';
import { useSettingsQuery } from '../shared/settings-query.js';

/**
 * The owner's privacy settings. They live on the server, which reads them each time it files an edited image, so the
 * page loads them, disables both controls while a change is saving, and goes back to the
 * last saved value if the change fails. The session's notice shows the failure.
 */
export function usePrivacySettings(session: Pick<Session, 'api' | 'invoke'> & { stamp?: number }) {
  const { api, invoke, stamp } = session;
  const [settings, setSettings] = useState<StudioSettings>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const savingRef = useRef(false);
  const readRef = useRef(0);
  const saveGeneration = useRef(0);
  const query = useSettingsQuery(api);
  const shared = useCachedLoader(query, { staleTime: 0 });
  const invalidate = useInvalidate();
  const seen = useRef(stamp);
  useEffect(() => {
    let active = true;
    const read = ++readRef.current;
    const changed = seen.current !== stamp;
    seen.current = stamp;
    if (savingRef.current) return;
    // A change replaces a read that started before it; otherwise join the one already running.
    if (changed) invalidate(query);
    void shared.load().then(loaded => {
      if (!active || read !== readRef.current || savingRef.current) return;
      setSettings(loaded);
      setFailed(false);
    }).catch(() => {
      if (!active || read !== readRef.current || savingRef.current) return;
      setSettings(undefined);
      setFailed(true);
    });
    return () => { active = false; };
  }, [query, shared, invalidate, stamp]);
  return {
    settings, saving, failed,
    async save(patch: SettingsPatch) {
      const generation = ++saveGeneration.current;
      const saved = settings;
      savingRef.current = true;
      readRef.current++;
      setSaving(true);
      setSettings(current => current && { ...current, ...patch });
      const next = await savePrivacyPatch({ patch, saved, invoke });
      if (generation !== saveGeneration.current) return;
      setSettings(next);
      savingRef.current = false;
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
    <Checkbox label={t('Remove location data from edited photos')} agentHandle="privacy-remove-location"
      checked={!settings.keepLocation} disabled={saving} attrs={{ 'aria-describedby': help }}
      onCheckedChange={({ checked }) => model.save({ keepLocation: !checked })}/>
    <p id={help} className="muted">{t('Strips GPS coordinates, place names and camera maker notes when saving edited copies to your Library. Capture date, camera settings and colour profile are kept.')}</p>
    <Checkbox label={t('Strip private metadata from saved files')} agentHandle="privacy-strip-metadata"
      checked={settings.stripMetadata} disabled={saving} attrs={{ 'aria-describedby': stripHelp }}
      onCheckedChange={({ checked }) => model.save({ stripMetadata: checked })}/>
    <p id={stripHelp} className="muted">{t('Removes document metadata, audio tags and scripts from files saved by modules. Files Sanaa cannot clean are still saved, with a notice. Photo location follows the setting above.')}</p>
  </section>;
}
