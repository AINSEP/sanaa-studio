import { join } from 'node:path';
import type { ChatService } from '@sanaa/chat';
import type { ChatAgent } from '@sanaa/contracts';
import { createChatAttachments } from '../adapters/jini/chat-attachments.js';
import { chatRoutes } from '../adapters/jini/chat-routes.js';
import { createChatFolders, type FolderPicker } from '../adapters/jini/folder-picker.js';
import type { createErrors } from '../errors.js';
import { chatFiles, type ChatMedia } from './bridges/chat-files.js';

export type { ChatMedia };

const toolConsole: ChatAgent = { id: 'local', name: 'Local tool console', available: true, authStatus: 'ok' };

/** Wires the chat's Jini parts: the attachment store and its routes, the agent inventory route and the folder chooser. */
export async function createChatRuntime({ root, errors, picker, media }: {
  root: string; errors: ReturnType<typeof createErrors>; picker?: FolderPicker; media(): ChatMedia;
}) {
  const report = (error: unknown, step: string) => errors.reporter.record({ error, step, operation: 'chat.files' }).errorId;
  const attachments = await createChatAttachments({ directory: join(root, 'chat-attachments'), report: error => { report(error, 'Expire chat attachments'); } });
  return {
    attachments: attachments.port,
    folders: createChatFolders({ platform: process.platform, env: process.env, picker }),
    files: chatFiles(media),
    routes(chat: ChatService) {
      const list = async (refresh: boolean) => [toolConsole, ...await chat.agents({ refresh }) ?? []];
      return chatRoutes({ store: attachments.store, report, agents: { listAgents: () => list(false), rescanAgents: () => list(true) } });
    },
    close: attachments.close,
  };
}
