import { z } from 'zod';
import { settingsDefaults, settingsPatch, studioSettings, type Migration, type SettingsPatch, type SqlPort, type StudioSettings } from '@sanaa/contracts';

const ddl = 'CREATE TABLE studio_settings (key TEXT PRIMARY KEY NOT NULL, value_json TEXT NOT NULL CHECK (json_valid(value_json)), updated INTEGER NOT NULL)';
/** No rows are seeded: a missing row means the default in `settingsDefaults`, so code and stored data cannot drift. */
export const settingsMigration: Migration = { id: '0011_studio_settings', sql: ddl, checksum: 'd507b3be76b6b02062144936930e353407eb4d21e11b503fe64483b4028d01df' };
const rows = z.array(z.object({ key: z.string(), value_json: z.string() }));
const keys = Object.keys(settingsDefaults) as (keyof StudioSettings)[];

/**
 * The owner's settings, one row per key. Reads go to SQLite every time, with no cache, so a change applies to the very
 * next use. Reads ignore unknown keys and fall back to the default for a value that no longer parses; writes take a
 * checked patch and store all of its keys in one statement, so they land together or not at all.
 */
export function createSettingsStore(required: { sql: SqlPort; now: () => number }) {
  return {
    async read(): Promise<StudioSettings> {
      const result = await required.sql.query({ text: 'SELECT key, value_json FROM studio_settings', args: [] });
      const stored = new Map(rows.parse(result.rows).map(row => [row.key, row.value_json]));
      return Object.fromEntries(keys.map(key => [key, storedValue(key, stored.get(key))])) as StudioSettings;
    },
    async write(input: SettingsPatch) {
      // Checked here as well as at the tool boundary, so no other caller can store a value that would not read back.
      const patch = settingsPatch.parse(input);
      const entries = keys.flatMap(key => patch[key] === undefined ? [] : [[key, JSON.stringify(patch[key])] as const]);
      if (!entries.length) return;
      const now = required.now();
      await required.sql.query({
        text: 'INSERT INTO studio_settings (key, value_json, updated) VALUES ' + entries.map(() => '(?, ?, ?)').join(', ')
          + ' ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated = excluded.updated',
        args: entries.flatMap(([key, value]) => [key, value, now]),
      });
    },
  };
}
export type SettingsStore = ReturnType<typeof createSettingsStore>;

function storedValue<K extends keyof StudioSettings>(key: K, text: string | undefined): StudioSettings[K] {
  if (text === undefined) return settingsDefaults[key];
  try {
    const parsed = studioSettings.shape[key].safeParse(JSON.parse(text));
    return parsed.success ? parsed.data as StudioSettings[K] : settingsDefaults[key];
  } catch {
    return settingsDefaults[key];
  }
}
