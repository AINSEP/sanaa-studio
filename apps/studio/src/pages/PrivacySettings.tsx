import { Checkbox } from '@jini-ai/ui-kit/react';
import { useId, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { SettingsPatch } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';
import { useStudioSettings } from '../shared/settings-query.js';

/**
 * The owner's privacy settings. They live on the server, which reads them each time it files an edited image, so the
 * page loads them, disables both controls while a change is saving, and goes back to the
 * last saved value if the change fails. The session's notice shows the failure.
 */
export function usePrivacySettings(session: Pick<Session, 'api' | 'invoke'> & { stamp?: number }) {
  const { data, error, save } = useStudioSettings(session);
  const [requested, setRequested] = useState<SettingsPatch>();
  const latest = useRef(0);
  return {
    settings: data && { ...data, ...requested }, saving: requested !== undefined, failed: !data && Boolean(error),
    async save(patch: SettingsPatch) {
      const generation = ++latest.current;
      setRequested(current => ({ ...current, ...patch }));
      await save(patch).catch(() => undefined);
      if (generation === latest.current) setRequested(undefined);
    },
  };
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
