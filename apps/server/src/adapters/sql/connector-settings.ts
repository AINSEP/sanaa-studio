import { parseJsonOrUndef } from '@jini-ai/core/contracts/storage';
import type { SqlPort } from '@sanaa/contracts';
import { z } from 'zod';

const key = (id: string) => 'connector.' + id;
const row = z.object({ serverId: z.string(), url: z.string(), enabled: z.boolean() });

/** Studio owns only endpoint preferences. No token, transport options or grants live in settings. */
export function connectorSettings(sql: SqlPort) {
  return {
    async list() {
      const result = await sql.query({ text: "SELECT value_json FROM studio_settings WHERE key GLOB 'connector.*'" });
      return result.rows.map(item => row.parse(parseJsonOrUndef({ s: z.object({ value_json: z.string() }).parse(item).value_json })));
    },
    async add(serverId: string, url: string) {
      const result = await sql.query({ text: 'INSERT INTO studio_settings (key,value_json,updated) VALUES (?,?,?) ON CONFLICT(key) DO NOTHING',
        args: [key(serverId), JSON.stringify({ serverId, url, enabled: true }), Date.now()] });
      return result.affected === 1;
    },
    async toggle(serverId: string, enabled: boolean) {
      const result = await sql.query({ text: "UPDATE studio_settings SET value_json=json_set(value_json,'$.enabled',json(?)),updated=? WHERE key=?",
        args: [JSON.stringify(enabled), Date.now(), key(serverId)] });
      return result.affected === 1;
    },
    async remove(serverId: string) {
      return (await sql.query({ text: 'DELETE FROM studio_settings WHERE key=?', args: [key(serverId)] })).affected === 1;
    },
  };
}
