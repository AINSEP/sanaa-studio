import { useRef, useState } from 'react';
import type { ChatAttachment, ChatMessage } from '@jini-ai/chat';
import { createDaemonAttachmentUploader, type ChatPaneAttachmentUploadOptions } from '@jini-ai/chat/react/chat-pane';
import { RemixIcon, type useT } from '@jini-ai/ui';
import { chatAttachmentLimit, chatBatchBytes, maxMediaBytes, mediaLimitMessage, type Asset } from '@sanaa/contracts';
import type { Session } from '../hooks.js';

type Translate = ReturnType<typeof useT>;

/** Jini's uploader, keeping each picked file so the page can still offer to save it to the Library. */
export function useAttachments(session: Session) {
  const [held] = useState(() => new Map<string, File>());
  const { api } = session;
  const [upload] = useState(() => createDaemonAttachmentUploader({ baseUrl: '', fetch: (url, options) => api.request(String(url), options) },
    { maxAttachmentCount: chatAttachmentLimit, maxAttachmentBytes: maxMediaBytes, maxBatchBytes: chatBatchBytes, timeoutMs: 60 * 60_000 }));
  const uploadAttachments = useRef(async (files: File[], options?: ChatPaneAttachmentUploadOptions) => {
    if (files.some(file => file.size > maxMediaBytes)) throw new Error(mediaLimitMessage(maxMediaBytes));
    const attachments = await upload(files, options);
    attachments.forEach((attachment, index) => held.set(attachment.path, files[index]!));
    return attachments;
  }).current;
  return { uploadAttachments, held };
}

/** The asset each file of an unfinished save became, so trying again does not add it twice. */
const unfinished = new WeakMap<File, string>();

/** Whether the asset is still in the Library: it may have been sent to Trash since it was imported. */
async function inLibrary(api: Session['api'], id: string) {
  const reply = await api.invoke('asset.get', { id });
  return reply.ok && !(reply.value as Asset).trashedAt;
}

/** Stages each file again and imports it. The first refusal stops and is shown. */
export async function saveToLibrary({ api, invoke, setNotice }: Session, files: readonly File[], t: Translate) {
  try {
    for (const file of files) {
      const earlier = unfinished.get(file);
      if (earlier && await inLibrary(api, earlier)) continue;
      const { uploadId } = await api.stage(file);
      const asset = await invoke('asset.import', { id: uploadId, uploadId, name: file.name.slice(0, 160), folderId: null }) as Asset | undefined;
      if (!asset) return false;
      unfinished.set(file, asset.id);
    }
    // The save is complete: saving these files again is deliberate and imports them again.
    for (const file of files) unfinished.delete(file);
    return true;
  } catch (error) {
    setNotice(error instanceof Error ? error.message : t('This file could not be imported.'));
    return false;
  }
}

/** Shown on a sent message only while the page still holds its files, so not after a reload. */
export function SaveAttachments({ message, held, session, t }: {
  message: ChatMessage; held: ReadonlyMap<string, File>; session: Session; t: Translate;
}) {
  const [state, setState] = useState<'ready' | 'saving' | 'saved' | 'failed'>('ready');
  const files = message.role === 'user' ? sentFiles(message.attachments, held) : [];
  if (!files.length) return null;
  async function save() {
    setState('saving');
    setState(await saveToLibrary(session, files, t) ? 'saved' : 'failed');
  }
  const label = t(state === 'saved' ? 'Saved to Library' : 'Save to Library');
  return <>
    <button type="button" className="jini-message-action-btn" aria-label={label} title={label} onClick={save}
      disabled={state === 'saving' || state === 'saved'}><RemixIcon name={state === 'saved' ? 'check-line' : 'folder-download-line'}/></button>
    {state === 'failed' && <span role="alert">{t('This file could not be imported.')}</span>}
  </>;
}
function sentFiles(attachments: readonly ChatAttachment[] = [], held: ReadonlyMap<string, File>) {
  return attachments.flatMap(attachment => held.get(attachment.path) ?? []);
}
