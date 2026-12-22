import { randomBytes, randomUUID } from 'node:crypto';
import type { Contributor, ProviderId } from '@sanaa/contracts';
import { chatTools, createChat, type ChatProvider, type ChatSelection, type ChatService } from '@sanaa/chat';
import { bindHistory } from '@sanaa/chat/sql';
import type { openDatabase } from '../../adapters/sql/database.js';
import type { createApprovals } from '../../approvals.js';
import type { createErrors } from '../../errors.js';

export async function mountChat(required: {
  db: Awaited<ReturnType<typeof openDatabase>>; provider: ChatProvider; selection: ChatSelection; approvals: ReturnType<typeof createApprovals>;
  errors: ReturnType<typeof createErrors>; clock(): number; root: string;
}): Promise<Contributor & { service: ChatService }> {
  const { db, provider, selection, approvals, errors, clock, root } = required;
  const owner = { scopeId: 'studio', ownerKind: 'user', ownerId: 'local-owner' } as const;
  const scope = (id: ProviderId) => provider.sessionScope?.(id, root) ?? JSON.stringify(['cli-v1', id, root]);
  const history = bindHistory({ kernel: db.kernel, sql: db.port, sessionScope: scope, owner, clock });
  const service = createChat({ history, provider, selection, now: clock, id: randomUUID, token: () => randomBytes(32).toString('hex'),
    timing: sample => { process.stderr.write(JSON.stringify({ event: 'chat.cli.timing', ...sample }) + '\n'); },
    report: error => errors.reporter.record({ error, step: 'Run local chat', operation: 'chat.run' }).errorId });
  return { ...chatTools({ chat: service, approve: approvals.respond }), service };
}
