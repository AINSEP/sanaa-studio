import { useId } from 'react';
import { useT } from '@jini-ai/ui';
import type { usePrivacySettings } from './PrivacySettings.js';

/** The Use personal settings switch for chats. It shares the Studio settings model with the privacy switches. */
export function PersonalCliSetting({ model, useTHook = useT }: { useTHook?: typeof useT; model: ReturnType<typeof usePrivacySettings> }) {
  const t = useTHook();
  const help = useId();
  const { settings, saving } = model;
  if (!settings) return null;
  return <section className="settings-group" aria-label={t('Personal settings')}>
    <label className="settings-toggle">
      <input type="checkbox" checked={settings.personalCliTools} disabled={saving} aria-describedby={help}
        onChange={event => model.save({ personalCliTools: event.currentTarget.checked })}/>
      <span>{t('Use personal settings')}</span>
    </label>
    <p id={help} className="muted">{t('Chats use your own Claude and Codex MCP servers, skills, settings and memory. Turn it off to run chats with Studio tools only. Applies from the next reply.')}</p>
  </section>;
}
