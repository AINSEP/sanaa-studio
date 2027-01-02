import { useCallback, useState } from 'react';
import { craftFinalStates, craftJob, id, type ModuleViewHost } from '@sanaa/contracts';
import type { z } from 'zod';
import { useFollowJob } from '../shared/job-follower.js';
import { newerJob } from '../shared/job-events.js';

/** A job that starts a new document has no source asset, and each module adds fields of its own. */
const craftJobView = craftJob.extend({ assetId: id.nullable() }).loose();
export type CraftJobView = z.output<typeof craftJobView>;

export const jobRunning = (job: CraftJobView) => !craftFinalStates.includes(job.state);

/**
 * The one Craft job a page shows: started here, followed until it ends, and hidden while the next one starts. Studio
 * shows the notice for a refused start, which leaves no job to describe unless an earlier one still runs.
 */
export function useCraftJob({ followJob }: Pick<ModuleViewHost, 'followJob'>, tool: string) {
  const [job, setJob] = useState<CraftJobView>();
  const [starting, setStarting] = useState(false);
  const [revision, setRevision] = useState<string>();
  const running = job !== undefined && jobRunning(job);
  if (job?.state === 'succeeded' && job.id !== revision) setRevision(job.id);
  const update = useCallback((value: unknown) => {
    const next = craftJobView.safeParse(value).data;
    if (next) setJob(current => current?.id === next.id ? newerJob(current, next) : current);
  }, []);
  const monitoring = useFollowJob({ follow: followJob, tool, id: running ? job.id : undefined, seed: job, onUpdate: update });
  const start = useCallback(async (run: () => Promise<unknown>) => {
    setStarting(true);
    try {
      const next = craftJobView.safeParse(await run()).data;
      setJob(current => next ?? (current && jobRunning(current) ? current : undefined));
    } finally { setStarting(false); }
  }, []);
  const clear = useCallback(() => setJob(undefined), []);
  return {
    job: starting ? undefined : job, monitoring, starting, running, busy: starting || running,
    /** The last job that saved something: the Library has changed since an older revision. */
    revision, start, update, clear,
  };
}
export type CraftJobModel = ReturnType<typeof useCraftJob>;

export const craftJobLabels: Record<CraftJobView['state'], string> = {
  queued: 'Edit queued', running: 'Editing…', succeeded: 'Saved to Library.', failed: 'Edit failed', cancelled: 'Edit cancelled',
};

/** How an ended job went: that it was saved, or the reason it was not. */
export function outcomeText(job: CraftJobView, t: ModuleViewHost['t']) {
  return t(job.state === 'succeeded' ? craftJobLabels.succeeded : job.message || craftJobLabels[job.state]);
}
