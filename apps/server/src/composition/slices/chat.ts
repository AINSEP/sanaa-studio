import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { createSqliteChatStore } from '@jini-ai/chat/store/sqlite';
import { accessMode, models, threadDirectory } from '@sanaa/chat-agent';
import type { Contributor } from '@sanaa/contracts';
import { bindHistory, chatTools, createChat, type ChatProvider, type ChatService } from '@sanaa/chat';
import type { openDatabase } from '../../adapters/sql/database.js';
import type { createApprovals } from '../../approvals.js';
import type { createErrors } from '../../errors.js';

export async function mountChat(required: {
  db: Awaited<ReturnType<typeof openDatabase>>; provider: ChatProvider; approvals: ReturnType<typeof createApprovals>;
  errors: ReturnType<typeof createErrors>; clock(): number; root: string;
}): Promise<Contributor & { service: ChatService }> {
  const { db, provider, approvals, errors, clock, root } = required;
  const owner = { scopeId: 'studio', ownerKind: 'user', ownerId: 'local-owner' } as const;
  const store = createSqliteChatStore({ kernel: db.kernel, scope: owner, clock: { nowMs: clock } });
  // Vary with pinned model, access policy and resolved thread cwd. A copied workspace cold-starts.
  const scope = JSON.stringify(['cli-v1', models, 'default', accessMode, join(root, 'agent-state', threadDirectory)]);
  const history = await bindHistory({ store, sql: db.port, sessionScope: scope, owner });
  const service = createChat({ history, provider, now: clock, id: randomUUID, token: () => randomBytes(32).toString('hex'),
    timing: sample => { process.stderr.write(JSON.stringify({ event: 'chat.cli.timing', ...sample }) + '\n'); },
    report: error => errors.reporter.record({ error, step: 'Run local chat', operation: 'chat.run' }).errorId });
  return { ...chatTools({ chat: service, approve: approvals.respond }), service };
}
