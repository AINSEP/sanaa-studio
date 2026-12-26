import { Checkbox } from '@jini-ai/ui-kit/react';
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
    <Checkbox label={t('Use personal settings')} agentHandle="chat-use-personal-settings"
      checked={settings.personalCliTools} disabled={saving} attrs={{ 'aria-describedby': help }}
      onCheckedChange={({ checked }) => model.save({ personalCliTools: checked })}/>
    <p id={help} className="muted">{t('Chats use your own Claude and Codex MCP servers, skills, settings and memory. Turn it off to leave them out. Applies from the next reply.')}</p>
  </section>;
}
