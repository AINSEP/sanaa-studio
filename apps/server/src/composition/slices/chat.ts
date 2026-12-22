import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { accessMode, models, threadDirectory } from '@sanaa/chat-agent';
import type { Contributor, ProviderId } from '@sanaa/contracts';
import { chatTools, createChat, type ChatAttachments, type ChatFiles, type ChatFolders, type ChatProvider, type ChatSelection, type ChatService } from '@sanaa/chat';
import { bindChatSettings, bindHistory } from '@sanaa/chat/sql';
import type { openDatabase } from '../../adapters/sql/database.js';
import type { createApprovals } from '../../approvals.js';
import type { createErrors } from '../../errors.js';

/** One provider's resume scope: its model, access policy and resolved thread cwd. A copied workspace cold-starts. */
export function sessionScope(provider: ProviderId, rest: readonly unknown[], model?: string) {
  const pinned = provider in models ? models[provider as keyof typeof models] : undefined;
  return JSON.stringify(['cli-v1', provider, model ?? pinned, ...rest]);
}

export async function mountChat(required: {
  db: Awaited<ReturnType<typeof openDatabase>>; provider: ChatProvider; selection: ChatSelection; approvals: ReturnType<typeof createApprovals>;
  errors: ReturnType<typeof createErrors>; clock(): number; root: string;
  runtime: { attachments: ChatAttachments; folders: ChatFolders; files: ChatFiles };
}): Promise<Contributor & { service: ChatService }> {
  const { db, provider, selection, approvals, errors, clock, root, runtime: { attachments, folders, files } } = required;
  const owner = { scopeId: 'studio', ownerKind: 'user', ownerId: 'local-owner' } as const;
  const scope = ({ provider, model, folder }: { provider: ProviderId; model?: string; folder?: string }) =>
    sessionScope(provider, ['default', accessMode, folder ?? join(root, 'agent-state', threadDirectory)], model);
  const history = bindHistory({ kernel: db.kernel, sql: db.port, sessionScope: scope, owner, clock });
  const service = createChat({ history, provider, selection, attachments, settings: bindChatSettings({ sql: db.port, clock }), now: clock, id: randomUUID, token: () => randomBytes(32).toString('hex'),
    timing: sample => { process.stderr.write(JSON.stringify({ event: 'chat.cli.timing', ...sample }) + '\n'); },
    report: error => errors.reporter.record({ error, step: 'Run local chat', operation: 'chat.run' }).errorId });
  return { ...chatTools({ chat: service, approve: approvals.respond, folders, files }), service };
}
