import { useMemo, useState } from 'react';
import { job, videoJobList, type Job } from '@sanaa/contracts';
import { ReadFailure, readTool, useReadState, type Session } from './hooks.js';
import { useFollowJob, useMountedFollow } from './job-follower.js';
import { jobFollower, newerJob } from './job-events.js';
import type { StudioApi } from './api.js';

export const jobPending = (value?: Job) => value?.state === 'queued' || value?.state === 'running';

type JobSession = Pick<Session, 'api' | 'stamp' | 'refresh'>;

export function useVideoJobs(session: JobSession, selected?: string) {
  const { api, stamp } = session;
  const read = useReadState({
    api, stamp, id: 'video.jobs.list', args: '{}', schema: videoJobList, load: () => readVideoJobs(api),
  });
  const known = useKnownJobs(session, { rows: read.value, selected });
  const jobs = (read.value ?? []).map(row => known.get(row.id) ?? row);
  return { read, jobs, current: selected ? known.get(selected) : undefined };
}

async function readVideoJobs(api: StudioApi) {
  const jobs: Job[] = [];
  const limit = 100;
  let after: string | undefined;
  do {
    const args = JSON.stringify({ limit, after });
    const reply = await readTool(api, { id: 'video.jobs.list', args, schema: videoJobList });
    const page = videoJobList.parse(reply.value);
    jobs.push(...page);
    if (page.length < limit) return jobs;
    const next = page.at(-1)!.id;
    if (after && next <= after) throw new ReadFailure('Studio could not read the answer.');
    after = next;
  } while (after);
  return jobs;
}

export function useVideoJob(session: Session, { id, saved }: { id?: string; saved?: Job }) {
  const rows = useMemo(() => saved ? [saved] : undefined, [saved]);
  const known = useKnownJobs(session, { rows, selected: id });
  return id ? known.get(id) : undefined;
}

function useKnownJobs({ api, refresh }: Pick<JobSession, 'api' | 'refresh'>, { rows, selected }: { rows?: Job[]; selected?: string }) {
  const [last, setLast] = useState<{ rows?: Job[]; known: ReadonlyMap<string, Job> }>({ known: new Map() });
  if (last.rows !== rows) setLast({ rows, known: mergeJobs(last.known, rows ?? []) });
  const follower = useMemo(() => jobFollower(api, refresh), [api, refresh]);
  const follow = useMountedFollow(follower);
  const current = selected ? last.known.get(selected) : undefined;
  useFollowJob({ follow, tool: '', id: !current || jobPending(current) ? selected : undefined, seed: current, onUpdate: value => {
    const update = job.safeParse(value).data;
    if (update) setLast(previous => ({ ...previous, known: mergeJobs(previous.known, [update]) }));
  } });
  return last.known;
}

function mergeJobs(known: ReadonlyMap<string, Job>, updates: Job[]) {
  const next = new Map(known);
  for (const row of updates) {
    const latest = newerJob(next.get(row.id), row);
    if (latest) next.set(row.id, latest);
  }
  return next;
}
