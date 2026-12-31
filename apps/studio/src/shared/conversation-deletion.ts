import type { StudioApi } from './api.js';

export type Deletion = { deleted: string[]; kept: string[]; failed: string[] };

export async function removeSelected(api: StudioApi, ids: readonly string[]) {
  const selected = [...new Set(ids)];
  const deleted: string[] = [];
  try {
    await deleteConversations(api, selected, deleted);
    return { deleted, kept: [], failed: [] };
  } catch (error) {
    const remaining = selected.slice(deleted.length);
    return { deleted, failed: remaining.slice(0, 1), kept: remaining.slice(1), error };
  }
}

// Stop at the first refusal. The caller reconciles completed deletes even if a later call fails.
export async function deleteConversations(api: StudioApi, ids: readonly string[], deleted: string[]) {
  for (const id of new Set(ids)) {
    const reply = await api.invoke('chat.conversation.delete', { id });
    if (!reply.ok) throw Object.assign(new Error(reply.message), reply);
    deleted.push(id);
  }
}
