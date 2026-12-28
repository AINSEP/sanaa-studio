import { useId } from 'react';
import { useT } from '@jini-ai/ui';
import { Checkbox } from '@jini-ai/ui-kit/react';
import { usePrivacySettings } from './PrivacySettings.js';

/** Whether open editors that only take a theme at startup are reloaded by themselves. Saved with the other settings. */
export function EditorReloadSetting({ session, useTHook = useT }: { useTHook?: typeof useT; session: Parameters<typeof usePrivacySettings>[0] }) {
  const model = usePrivacySettings(session);
  const t = useTHook();
  const help = useId();
  const { settings, saving, failed } = model;
  if (failed) return <p role="status">{t('Studio could not load this setting.')}</p>;
  return <div className="page appearance-page"><section className="settings-group panel appearance-panel" aria-label={t('Editors')}>
    <Checkbox label={t('Reload editors to match the theme')} agentHandle="appearance-reload-editors"
      checked={settings?.reloadEditorsOnTheme ?? false} disabled={saving || !settings} attrs={{ 'aria-describedby': help }}
      onCheckedChange={({ checked }) => model.save({ reloadEditorsOnTheme: checked })}/>
    <p id={help} className="muted">{t('When Studio turns light or dark, an open TextureCraft, MaterialCraft or DesignCraft saves a copy of its project to the Library, reloads and reopens it. Reloading clears the editor’s undo history. An editor that cannot be saved safely stays as it is.')}</p>
  </section></div>;
}
