import { openSqliteTraceDatabase } from '@jini-ai/provider-plugins/observability-sqlite-trace/load';

/**
 * The plugin's `open` port: Jini's synchronous SQLite opener (WAL, a 5-second busy timeout, IMMEDIATE transactions).
 * Schema validation stays with the provider, as it did before the opener moved to Jini.
 */
export function openTraceDatabase(required: { path: string }): ReturnType<typeof openSqliteTraceDatabase> {
  return openSqliteTraceDatabase(required, { validateSchema: false });
}
