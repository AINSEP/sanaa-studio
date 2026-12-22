import { chatFolder, chatSettingsChange, defineTool, exampleId, id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';
import type { ChatService } from '../service.js';
import type { ChatFiles, ChatFolders } from './ports.js';

const attachmentId = z.string().regex(/^attachment:[a-f0-9-]{36}$/);
const sampleAttachment = 'attachment:' + exampleId;

export const settingsRisk = {
  'chat.conversation.settings.get': 'read', 'chat.conversation.settings.set': 'write', 'chat.folder.status': 'read', 'chat.folder.pick': 'write',
  'chat.attachment.read': 'read', 'chat.attachment.save_to_library': 'write',
} satisfies Record<string, Risk>;

export function settingsTools({ chat, folders, files }: { chat: ChatService; folders: ChatFolders; files: ChatFiles }) {
  return [...conversationTools(chat), ...folderTools(chat, folders), ...attachmentTools(chat, files)];
}

function conversationTools(chat: ChatService) {
  return [
    defineTool({ id: 'chat.conversation.settings.get', risk: 'read', description: 'Read the assistant, model, effort and folder a chat conversation runs with.\nUse when: Checking which CLI, model or folder a chat uses before changing it.\nDon\'t use when: Checking which CLIs are installed and signed in; use chat.providers instead.\nArguments: conversationId (optional UUID; omit for the default thread).\nReturns: Object with conversationId and optional provider, model, reasoning and folder. An absent field means Studio\'s default.\nSide effects: None; read-only.\nFails when: not_found if the conversation does not exist.\nExample requests: "which model is this chat using?"; "what folder is the chat working in?".', keywords: ['chat model', 'chat settings', 'chat folder', 'reasoning effort'],
      input: z.strictObject({ conversationId: id.optional() }), example: {}, run: ({ conversationId }) => chat.settings.get(conversationId) }),
    defineTool({ id: 'chat.conversation.settings.set', risk: 'write', description: 'Change the assistant, model, effort or working folder of one chat conversation, from its next reply.\nUse when: The owner asks to switch this chat to another model, effort, CLI or folder.\nDon\'t use when: Sending a message; use chat.send instead.\nArguments: conversationId (optional; omit for the default thread), provider, model, reasoning and folder (absolute path). An omitted field is kept and null clears model, reasoning or folder. A new provider clears the old model and effort.\nReturns: The saved settings with conversationId.\nSide effects: Saves the settings in SQLite. A changed provider, model or folder starts a fresh CLI session that is given the earlier messages.\nFails when: not_found if the conversation does not exist; invalid_input for a model starting with a dash or a relative folder.\nExample requests: "use Opus for this chat"; "work in my project folder".', keywords: ['change model', 'switch model', 'set chat folder', 'set effort'],
      input: chatSettingsChange, example: { conversationId: exampleId, provider: 'claude', model: 'sonnet' },
      run: (change, { caller }) => chat.settings.set(change, caller) }),
  ];
}

function folderTools(chat: ChatService, folders: ChatFolders) {
  return [
    defineTool({ id: 'chat.folder.status', risk: 'read', description: 'Check whether this computer can show a folder chooser, whether a folder exists, and which folders chats have used.\nUse when: Before offering the folder chooser, or checking a saved chat folder is still there.\nDon\'t use when: Changing a chat\'s folder; use chat.conversation.settings.set instead.\nArguments: directory (optional absolute path to check).\nReturns: Object with available, reason (why there is no chooser), exists (only with directory) and recent (folder paths).\nSide effects: None; read-only.\nFails when: invalid_input if directory is not an absolute path.\nExample requests: "is that chat folder still there?"; "which folders have I used in chat?".', keywords: ['folder chooser', 'recent folders', 'directory exists'],
      input: z.strictObject({ directory: chatFolder.optional() }), example: {},
      run: async ({ directory }) => ({ ...folders.status(), recent: await chat.recentFolders(),
        ...(directory === undefined ? {} : { exists: await folders.exists(directory) }) }) }),
    defineTool({ id: 'chat.folder.pick', risk: 'write', serialize: false, description: 'Open this computer\'s folder chooser and return the folder the owner picks.\nUse when: The owner asks to choose a folder for the chat.\nDon\'t use when: The folder path is already known; use chat.conversation.settings.set instead.\nArguments: None (pass {}).\nReturns: Object with path, or null when the owner cancels.\nSide effects: Shows a dialog on the owner\'s screen. It does not change any chat.\nFails when: unavailable if this computer has no folder chooser; busy if a chooser is already open.\nExample requests: "let me choose a folder"; "open the folder picker".', keywords: ['choose folder', 'folder dialog', 'browse folder'],
      input: z.strictObject({}), example: {}, run: async () => ({ path: await folders.pick() }) }),
  ];
}

function attachmentTools(chat: ChatService, files: ChatFiles) {
  return [
    defineTool({ id: 'chat.attachment.read', risk: 'read', description: 'Read a file the owner attached to the message being answered.\nUse when: The message lists an attached file and you need its content.\nDon\'t use when: Reading Library assets; use the Library and editor tools instead.\nArguments: id (the attachment id listed with the message), offset (optional character position to continue a long text).\nReturns: The image itself, or the file\'s text with nextOffset when more remains.\nSide effects: None; read-only.\nFails when: not_found once the reply has ended or for another reply\'s file; unavailable for a file that is neither an image nor text.\nExample requests: "look at the picture I attached"; "summarize this file".', keywords: ['read attachment', 'attached image', 'attached file', 'uploaded file'],
      input: z.strictObject({ id: attachmentId, offset: z.number().int().nonnegative().optional() }), example: { id: sampleAttachment },
      run: ({ id: attachment, offset }) => files.read(chat.attachment(attachment), offset ?? 0) }),
    defineTool({ id: 'chat.attachment.save_to_library', risk: 'write', description: 'Save a file attached to the current message into the Library.\nUse when: The owner asks to keep, save or import an attached file.\nDon\'t use when: The owner only wants the file looked at; use chat.attachment.read instead.\nArguments: id (the attachment id listed with the message), folderId (optional Library folder UUID; omit for the root).\nReturns: The new Library asset.\nSide effects: Copies the file into managed Library storage.\nFails when: not_found once the reply has ended (ask the owner to attach it again) or for a missing folder; invalid_input for a file type the Library does not take.\nExample requests: "save this image to my Library"; "add the attached clip to Media".', keywords: ['save attachment', 'import attachment', 'add to library', 'keep file'],
      input: z.strictObject({ id: attachmentId, folderId: id.nullable().optional() }), example: { id: sampleAttachment },
      run: ({ id: attachment, folderId }) => files.save(chat.attachment(attachment), folderId ?? null) }),
  ];
}
