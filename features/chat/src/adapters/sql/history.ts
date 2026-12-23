import { chatMessage, type SqlPort } from '@sanaa/contracts';
import type { ChatOwnerScope } from '@jini-ai/chat/store';
import { createSqliteChatStore } from '@jini-ai/chat/store/sqlite';
import { parseJsonOrUndef } from '@jini-ai/core/contracts/storage';
import { z } from 'zod';
import type { ChatHistory, SessionKey } from '../../ports.js';

const sessionRow = z.object({ session: z.string().max(256) });
const messages = z.array(chatMessage);
// Context for the CLI only: events Studio cannot read must not stop the next message.
const storedEvents = chatMessage.shape.events.catch(undefined);
const storedFiles = chatMessage.shape.attachments.catch(undefined);
type Storage = { sql: SqlPort; owner: ChatOwnerScope };

export { bindChatSettings } from './settings.js';

export function bindHistory(required: Storage & {
  kernel: Parameters<typeof createSqliteChatStore>[0]['kernel']; sessionScope(key: SessionKey): string; clock(): number;
}): ChatHistory {
  const { kernel, sql, sessionScope, owner, clock } = required;
  const store = createSqliteChatStore({ kernel, scope: owner, clock: { nowMs: clock } });
  return {
    list: store.list,
    get: id => store.get({ id }),
    create: id => store.create({ id }),
    rename: (input, source) => store.rename(input, { source }),
    delete: id => store.delete({ id }),
    async messages(id) { return messages.parse(await store.messages({ conversationId: id })); },
    recent: (id, limit) => recent(required, { id, limit }),
    async save(conversationId, message) {
      const saved = await store.appendMessage({ conversationId, message });
      if (!saved) throw new Error('Studio conversation is unavailable.');
      return chatMessage.parse(saved);
    },
    ...sessions(sql, sessionScope),
  };
}

function sessions(sql: SqlPort, sessionScope: (key: SessionKey) => string): Pick<ChatHistory, 'session' | 'setSession' | 'keepSession'> {
  const row = (conversationId: string, key: SessionKey) => [conversationId, sessionScope(key), key.provider];
  return {
    async session(conversationId, key) {
      const result = await sql.query({ text: 'SELECT session FROM studio_conversation_sessions WHERE conversation_id = ? AND scope = ? AND provider = ?',
        args: row(conversationId, key) });
      return sessionRow.optional().parse(result.rows[0])?.session;
    },
    async setSession({ conversationId, session, ...key }) {
      if (!session) {
        await sql.query({ text: 'DELETE FROM studio_conversation_sessions WHERE conversation_id = ? AND scope = ? AND provider = ?', args: row(conversationId, key) });
        return;
      }
      await sql.query({ text: 'INSERT INTO studio_conversation_sessions (conversation_id, scope, provider, session) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT(conversation_id, scope, provider) DO UPDATE SET session = excluded.session', args: [...row(conversationId, key), session] });
    },
    async keepSession({ conversationId, ...key }) {
      await sql.query({ text: 'DELETE FROM studio_conversation_sessions WHERE conversation_id = ? AND NOT (scope = ? AND provider = ?)',
        args: row(conversationId, key) });
    },
  };
}

// Jini's history projection starts at the oldest row. CLI cold-start needs an indexed tail, with the tool calls
// that `promptHistory` cuts to size.
async function recent({ sql, owner }: Storage, { id, limit }: { id: string; limit: number }) {
  const result = await sql.query({
    text: 'SELECT m.id, m.role, m.content, m.agent_id AS agentId, m.created_at AS createdAt, m.run_status AS runStatus, m.events_json AS events, m.attachments_json AS attachments ' +
      'FROM ai_chat_messages m JOIN ai_chats c ON c.id = m.conversation_id ' +
      'WHERE c.id = ? AND c.scope_id = ? AND c.owner_kind = ? AND c.owner_id = ? ORDER BY m.position DESC LIMIT ?',
    args: [id, owner.scopeId, owner.ownerKind, owner.ownerId, limit],
  });
  const row = z.object({ runStatus: z.string().nullable(), agentId: z.string().nullable(), events: z.string().nullable(), attachments: z.string().nullable() }).passthrough();
  return result.rows.reverse().map(input => {
    const { runStatus, agentId, events, attachments, ...rest } = row.parse(input);
    return chatMessage.parse({ ...rest, runStatus: runStatus ?? undefined, agentId: agentId ?? undefined,
      events: storedEvents.parse(parseJsonOrUndef({ s: events })), attachments: storedFiles.parse(parseJsonOrUndef({ s: attachments })) });
  });
}
