import type { EditorConnection, LiveEditors } from '@sanaa/contracts';
import { createLiveEditors } from './live.js';
import { createPageSessions, type PageSessions } from './sessions.js';
import { createTransfers, type Transfers } from './transfers.js';

export type EditorLive = { editors: LiveEditors; register(connection: EditorConnection): void; routes: PageSessions['routes']; transfers: Transfers };

/** Live editor pages: what tools call (`editors`) and what the HTTP router serves (`routes`, `transfers`, `register`). */
export function createEditorLive(required: { report(error: unknown, step: string): string; connectMs?: number }): EditorLive {
  const sessions = createPageSessions(required.report);
  const transfers = createTransfers();
  const live = createLiveEditors({ sessions, transfers, connectMs: required.connectMs });
  return { ...live, routes: sessions.routes, transfers };
}
