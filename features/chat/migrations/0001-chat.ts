import { CHAT_HISTORY_DDL } from '@jini-ai/chat/store/sqlite';
import type { Migration } from '@sanaa/contracts';

const sql = CHAT_HISTORY_DDL + `
CREATE TABLE studio_chat_sessions (
  scope TEXT NOT NULL,
  provider TEXT NOT NULL,
  session TEXT NOT NULL,
  PRIMARY KEY (scope, provider)
);
`;
const conversations = `
CREATE TABLE studio_conversation_sessions (
  conversation_id TEXT NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  provider TEXT NOT NULL,
  session TEXT NOT NULL,
  PRIMARY KEY (conversation_id, scope, provider)
);
INSERT INTO studio_conversation_sessions (conversation_id, scope, provider, session)
SELECT c.id, s.scope, s.provider, s.session FROM studio_chat_sessions s
JOIN ai_chats c ON c.id = '7ac47316-04b8-434c-80b4-100aacae9f08';
DROP TABLE studio_chat_sessions;
`;
export const migrations: readonly Migration[] = [
  { id: '0006_studio_chat', sql, checksum: 'b42200e9a305ad95eeb064caaf5cd5e6debd218a5dce3c775b7c90186493b583' },
  { id: '0009_studio_conversations', sql: conversations, checksum: '8b904ece0ce48fd3d666f8ea8f592eca8b4cf584d84d840245fe1405e004f8ac' },
];
