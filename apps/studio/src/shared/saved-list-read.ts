import type { ZodType } from 'zod';
import type { StudioApi } from './api.js';
import { ReadFailure, readTool, useReadState } from './hooks.js';

type SavedList<T> = { id: 'canvas.document.list' | 'project.list' | 'video.jobs.list'; schema: ZodType<T[]> };

export function useSavedList<T extends { id: string }>({ api, id, schema, stamp, pollStamp, limit = 50, args = '{}' }: SavedList<T> & {
  api: StudioApi; stamp: number; pollStamp?: number; limit?: number; args?: string;
}) {
  return useReadState({ api, id, schema, stamp, pollStamp, args, load: () => readSavedList(api, { id, schema, limit }) });
}

async function readSavedList<T extends { id: string }>(api: StudioApi, { id, schema, limit }: SavedList<T> & { limit: number }) {
  const items: T[] = [];
  let after: string | undefined;
  for (;;) {
    const reply = await readTool(api, { id, schema, args: JSON.stringify({ limit, after }) });
    const page = schema.parse(reply.value);
    items.push(...page);
    if (page.length < limit) return items;
    const next = page.at(-1)!.id;
    if (after && next <= after) throw new ReadFailure('Studio could not read the answer.');
    after = next;
  }
}
