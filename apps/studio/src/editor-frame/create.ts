import { craftJob } from '@sanaa/contracts';
import type { EditorDocuments } from '../module-views.js';
import type { Session } from '../shared/hooks.js';
import { streamJob } from '../shared/job-events.js';

const made = craftJob.pick({ state: true, resultAssetIds: true, message: true }).loose();

/** Run the module's tool that files a new document in the Library, and give that item once its job is done. */
export async function createInLibrary(session: Pick<Session, 'api' | 'invoke' | 'setNotice'>, { tool, input, jobTool }: NonNullable<EditorDocuments['create']>) {
  const id = crypto.randomUUID();
  if (await session.invoke(tool, { id, ...input }) === undefined) return undefined;
  let last: unknown;
  try {
    await streamJob({ api: session.api, id, tool: jobTool, signal: new AbortController().signal, onUpdate: value => { last = value; } });
    const job = made.parse(last);
    if (job.state === 'succeeded') return job.resultAssetIds[0];
    session.setNotice(job.message ?? '');
  } catch (error) {
    session.setNotice(error instanceof Error ? error.message : String(error));
  }
  return undefined;
}
