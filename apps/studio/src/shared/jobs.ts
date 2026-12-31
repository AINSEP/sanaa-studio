import { useMemo, useState } from 'react';
import { job, videoJobList, type Job } from '@sanaa/contracts';
import type { Session } from './hooks.js';
import { useSavedList } from './saved-list-read.js';
import { useFollowJob, useMountedFollow } from './job-follower.js';
import { jobFollower, newerJob } from './job-events.js';

export const jobPending = (value?: Job) => value?.state === 'queued' || value?.state === 'running';

type JobSession = Pick<Session, 'api' | 'stamp' | 'refresh'>;

export function useVideoJobs(session: JobSession, selected?: string) {
  const { api, stamp } = session;
  const read = useSavedList({ api, stamp, id: 'video.jobs.list', schema: videoJobList, limit: 100 });
  const { known, monitoring } = useKnownJobs(session, { rows: read.value, selected });
  const jobs = (read.value ?? []).map(row => known.get(row.id) ?? row);
  return { read, jobs, monitoring, current: selected ? known.get(selected) : undefined };
}

export function useVideoJob(session: Session, input: { id?: string; saved?: Job }) {
  return useVideoObservation(session, input).current;
}

export function useVideoObservation(session: Session, { id, saved }: { id?: string; saved?: Job }) {
  const rows = useMemo(() => saved ? [saved] : undefined, [saved]);
  const { known, monitoring } = useKnownJobs(session, { rows, selected: id });
  return { current: id ? known.get(id) : undefined, monitoring };
}

function useKnownJobs({ api, refresh }: Pick<JobSession, 'api' | 'refresh'>, { rows, selected }: { rows?: Job[]; selected?: string }) {
  const [last, setLast] = useState<{ rows?: Job[]; known: ReadonlyMap<string, Job> }>({ known: new Map() });
  if (last.rows !== rows) setLast({ rows, known: mergeJobs(last.known, rows ?? []) });
  const follower = useMemo(() => jobFollower(api, refresh), [api, refresh]);
  const follow = useMountedFollow(follower);
  const current = selected ? last.known.get(selected) : undefined;
  const monitoring = useFollowJob({ follow, tool: '', id: !current || jobPending(current) ? selected : undefined, seed: current, onUpdate: value => {
    const update = job.safeParse(value).data;
    if (update) setLast(previous => ({ ...previous, known: mergeJobs(previous.known, [update]) }));
  } });
  return { known: last.known, monitoring };
}

function mergeJobs(known: ReadonlyMap<string, Job>, updates: Job[]) {
  const next = new Map(known);
  for (const row of updates) {
    const latest = newerJob(next.get(row.id), row);
    if (latest) next.set(row.id, latest);
  }
  return next;
}
