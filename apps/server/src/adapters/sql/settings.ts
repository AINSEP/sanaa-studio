import { parseJsonOrUndef } from '@jini-ai/core/contracts/storage';
import { z } from 'zod';
import { providerId, settingsDefaults, settingsPatch, studioSettings, type LocalAccessMode, type Migration, type ProviderId, type SettingsPatch, type SqlPort, type StudioSettings } from '@sanaa/contracts';

const ddl = 'CREATE TABLE studio_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL CHECK (json_valid(value_json)), updated INTEGER NOT NULL)';
/** No rows are seeded: a missing row means the default in `settingsDefaults`, so code and stored data cannot drift. */
export const settingsMigration: Migration = { id: '0011_studio_settings', sql: ddl, checksum: 'd507b3be76b6b02062144936930e353407eb4d21e11b503fe64483b4028d01df' };
const rows = z.array(z.object({ key: z.string(), value_json: z.string() }));
// The guard records the last mode applied by Studio. It is updated atomically with the setting.
const accessGuard = 'localAccess.guard';
// The chat runtime choice is its own key: it is not a Studio setting the owner edits through settingsPatch.
const chatProviderKey = 'chat.provider';
const keys = Object.keys(settingsPatch.shape) as (keyof SettingsPatch)[];

export function createSettingsStore({ sql, now }: { sql: SqlPort; now: () => number }) {
  return {
    async read(): Promise<StudioSettings> {
      const result = await sql.query({ text: 'SELECT key, value_json FROM studio_settings', args: [] });
      const stored = new Map(rows.parse(result.rows).map(row => [row.key, row.value_json]));
      const settings = Object.fromEntries(keys.map(key => [key, storedValue(key, stored.get(key))])) as Omit<StudioSettings, 'localAccess'>;
      return { ...settings, localAccess: accessMode(stored) };
    },
    async localAccess() {
      const result = await sql.query({ text: 'SELECT key, value_json FROM studio_settings WHERE key IN (?, ?)', args: ['localAccess', accessGuard] });
      return accessMode(new Map(rows.parse(result.rows).map(row => [row.key, row.value_json])));
    },
    async setLocalAccess(mode: LocalAccessMode) {
      await saveSettings(sql, now(), localAccessEntries(mode));
    },
    async chatProvider(): Promise<ProviderId | undefined> {
      const result = await sql.query({ text: 'SELECT key, value_json FROM studio_settings WHERE key = ?', args: [chatProviderKey] });
      const stored = new Map(rows.parse(result.rows).map(row => [row.key, row.value_json]));
      return providerId.safeParse(parseJsonOrUndef({ s: stored.get(chatProviderKey) })).data;
    },
    async setChatProvider(provider: ProviderId) {
      await saveSettings(sql, now(), [[chatProviderKey, JSON.stringify(providerId.parse(provider))]]);
    },
    async write(input: SettingsPatch, mode?: LocalAccessMode) {
      const patch = settingsPatch.parse(input);
      const entries: (readonly [string, string])[] = keys.flatMap(key => patch[key] === undefined ? [] : [[key, JSON.stringify(patch[key])] as const]);
      if (mode !== undefined) entries.push(...localAccessEntries(mode));
      if (entries.length) await saveSettings(sql, now(), entries);
    },
  };
}

function localAccessEntries(mode: LocalAccessMode) {
  const value = JSON.stringify(studioSettings.shape.localAccess.parse(mode));
  return [['localAccess', value], [accessGuard, value]] as const;
}

function accessMode(stored: ReadonlyMap<string, string>): LocalAccessMode {
  const requested = storedValue('localAccess', stored.get('localAccess'));
  const applied = studioSettings.shape.localAccess.safeParse(parseJsonOrUndef({ s: stored.get(accessGuard) }));
  // A disk edit can change the setting without changing the mode applied by Studio.
  // A missing or unreadable guard says nothing about what was applied, so it cannot unlock a saved 'locked'.
  return applied.success ? applied.data : requested;
}

async function saveSettings(sql: SqlPort, now: number, entries: readonly (readonly [string, string])[]) {
  await sql.query({
    text: 'INSERT INTO studio_settings (key, value_json, updated) VALUES ' + entries.map(() => '(?, ?, ?)').join(', ')
      + ' ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated = excluded.updated',
    args: entries.flatMap(([key, value]) => [key, value, now]),
  });
}

export type SettingsStore = ReturnType<typeof createSettingsStore>;

function storedValue<K extends keyof StudioSettings>(key: K, text: string | undefined): StudioSettings[K] {
  const parsed = studioSettings.shape[key].safeParse(parseJsonOrUndef({ s: text }));
  return parsed.success ? parsed.data as StudioSettings[K] : settingsDefaults[key];
}
