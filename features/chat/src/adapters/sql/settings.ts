import { chatSettings, type ChatSettings, type SqlPort } from '@sanaa/contracts';
import { parseJsonOrUndef } from '@jini-ai/core/contracts/storage';
import { z } from 'zod';
import type { ChatSettingsStore } from '../../ports.js';

const stored = z.object({ settings: z.string() });
/** The owner's latest choice has its own row: conversation ids are UUIDs, so it cannot collide. */
const latest = 'last';

export function bindChatSettings({ sql, clock }: { sql: SqlPort; clock(): number }): ChatSettingsStore {
  const read = async (key: string) => {
    const result = await sql.query({ text: 'SELECT settings_json AS settings FROM studio_chat_settings WHERE conversation_id = ?', args: [key] });
    const row = stored.optional().parse(result.rows[0]);
    return row && chatSettings.safeParse(parseJsonOrUndef({ s: row.settings })).data;
  };
  const write = async (key: string, settings: ChatSettings | undefined) => {
    if (!settings) {
      await sql.query({ text: 'DELETE FROM studio_chat_settings WHERE conversation_id = ?', args: [key] });
      return;
    }
    await sql.query({ text: 'INSERT INTO studio_chat_settings (conversation_id, settings_json, updated_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(conversation_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at',
    args: [key, JSON.stringify(settings), clock()] });
  };
  return {
    get: read, put: write, last: () => read(latest), setLast: settings => write(latest, settings),
    async folders() {
      const result = await sql.query({ text: "SELECT json_extract(settings_json, '$.folder') AS folder FROM studio_chat_settings " +
        'WHERE folder IS NOT NULL GROUP BY folder ORDER BY max(updated_at) DESC LIMIT 10', args: [] });
      return result.rows.map(row => z.object({ folder: z.string() }).parse(row).folder);
    },
  };
}
