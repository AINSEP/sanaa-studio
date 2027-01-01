import { join } from 'node:path';
import { sqliteKernel } from '@jini-ai/db/kernel/sqlite';
import { openNodeSqlite } from '@jini-ai/db/sqlite';
import { pluginActivationRepoFor, type PluginActivationDatabase } from '@jini-ai/plugins/host/sql';

export function pluginActivations(root: string) {
  const db = openNodeSqlite(join(root, 'plugins.sqlite'));
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS activations (
      workspace_id TEXT NOT NULL, plugin_id TEXT NOT NULL, version TEXT NOT NULL, enabled INTEGER NOT NULL,
      updated_at TEXT NOT NULL, quarantined_at TEXT, quarantine_reason TEXT, quarantine_failure_count INTEGER,
      PRIMARY KEY (workspace_id, plugin_id))`);
    const kernel = sqliteKernel<PluginActivationDatabase>({ source: db });
    return { repo: pluginActivationRepoFor({ kernel, tables: { activations: 'activations' } }), close: () => db.close() };
  } catch (error) { db.close(); throw error; }
}
