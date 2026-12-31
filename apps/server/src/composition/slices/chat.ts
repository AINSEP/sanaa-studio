import { createStreamingRedactor } from '@jini-ai/core/redaction';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Tool } from '@sanaa/contracts';
import { chatTools, createChat, type ChatAttachments, type ChatFiles, type ChatFolders, type ChatProvider, type ChatSelection, type ChatService, type SessionKey } from '@sanaa/chat';
import { bindChatSettings, bindHistory } from '@sanaa/chat/sql';
import type { openDatabase } from '../../adapters/sql/database.js';
import type { createApprovals } from '../../approvals.js';
import { newIncidentId, type createErrors } from '../../errors.js';

export async function mountChat(required: {
  db: Awaited<ReturnType<typeof openDatabase>>; provider: ChatProvider; selection: ChatSelection; approvals: ReturnType<typeof createApprovals>;
  errors: ReturnType<typeof createErrors>; clock(): number; root: string;
  runtime: { attachments: ChatAttachments; folders: ChatFolders; files: ChatFiles };
}): Promise<{ service: ChatService; tools: readonly Tool[] }> {
  const { db, provider, selection, approvals, errors, clock, root, runtime: { attachments, folders, files } } = required;
  const owner = { scopeId: 'studio', ownerKind: 'user', ownerId: 'local-owner' } as const;
  const scope = ({ provider: id, model, folder }: SessionKey) =>
    provider.sessionScope?.(id, root, { model, folder }) ?? JSON.stringify(['cli-v1', id, root, model, folder]);
  const history = bindHistory({ kernel: db.kernel, sql: db.port, sessionScope: scope, owner, clock });
  const service = createChat({ history, provider, selection, attachments, settings: bindChatSettings({ sql: db.port, clock }), now: clock, id: randomUUID, token: () => randomBytes(32).toString('hex'),
    redactReply: token => createStreamingRedactor({ vendorKeys: true, exactSecrets: [token], marker: '[redacted]' }),
    timing: sample => { process.stderr.write(JSON.stringify({ event: 'chat.cli.timing', ...sample }) + '\n'); },
    newIncidentId, report: (error, errorId) => errors.reporter.record({ error, step: 'Run local chat', operation: 'chat.run' }, { errorId }).errorId });
  return { ...chatTools({ chat: service, approve: approvals.respond, folders, files }), service };
}
