import { AttachmentRejectedError, createDiskAttachmentStore } from '@jini-ai/daemon/http';
import type { ChatAttachments } from '@sanaa/chat';
import { chatAttachmentLimit, chatBatchBytes, Refusal } from '@sanaa/contracts';

const pruneMs = 5 * 60_000;

/** Jini's disk store for chat uploads, behind Studio's port. It holds a file until its run ends or it expires unsent. */
export async function createChatAttachments({ directory, report }: { directory: string; report(error: unknown): void }) {
  // Jini's own defaults are 10 files of 100 MiB. A file is streamed to disk here, so what bounds it is the disk.
  const store = await createDiskAttachmentStore({ uploadDirectory: directory }, { maxAttachments: chatAttachmentLimit,
    maxStoredAttachments: 10 * chatAttachmentLimit, maxBatchBytes: chatBatchBytes, maxStoredBytes: 2 * chatBatchBytes });
  const prune = setInterval(() => { void store.pruneExpired({}).catch(report); }, pruneMs);
  prune.unref();
  const port: ChatAttachments = {
    async claim({ attachments, runId }) {
      const claimed = await store.claim({ attachments, runId }).catch((error: unknown) => {
        if (!(error instanceof AttachmentRejectedError)) throw error;
        throw new Refusal('invalid_input', 'An attachment is no longer available. Attach it again.');
      });
      return claimed.attachments.map((file, index) => ({ id: attachments[index]!.path, name: file.name, kind: file.kind, size: file.size, path: file.path }));
    },
    release: runId => store.cleanupRun({ runId }),
  };
  return { port, store, async close() { clearInterval(prune); await store.dispose(); } };
}
