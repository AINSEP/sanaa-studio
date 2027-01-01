import { Button } from '@jini-ai/ui-kit/react';
import { useEffect, useState } from 'react';
import { LoadFailureNotice, useT } from '@jini-ai/ui';
import { captionGenerationStatus, id, job, monitoringNotice, type CaptionCue, type Job, type Project } from '@sanaa/contracts';
import { z } from 'zod';
import { useMountedInvoke, useReadState, type Session } from '../shared/hooks.js';
import { newerJob } from '../shared/job-events.js';
import { jobPending, useVideoObservation } from '../shared/jobs.js';

const ids = z.object({ ids: z.tuple([id]) });
type Props = {
  project: Project; session: Session; jobs: Job[];
  hasCaptions: boolean; review(cues: CaptionCue[]): void;
};

export function ProjectCaptionGeneration({ project, session, jobs, hasCaptions, review }: Props) {
  const t = useT();
  const model = useCaptionJob(project, session, jobs);
  const [confirm, setConfirm] = useState(false);
  const { status } = model;
  const start = () => {
    if (hasCaptions) setConfirm(true);
    else void model.start();
  };
  const replace = () => { setConfirm(false); void model.start(true); };
  const keep = () => setConfirm(false);
  return <>
    <div className="toolbar">
      <Button variant="secondary" agentHandle="captions-generate" onPress={start} disabled={!status?.available || model.busy}>{t('Write captions automatically')}</Button>
    </div>
    {status?.available === false && <p>{t(status.reason === 'permission'
      ? 'Allow Speech Recognition in macOS System Settings to write captions.'
      : 'On-device speech recognition is unavailable.')}</p>}
    {confirm && <div className="caption-confirm type-panel">
      <p>{t('Writing captions automatically replaces the saved cues and any unsaved edits.')}</p>
      <div className="toolbar">
        <Button variant="secondary" agentHandle="captions-replace-generated" disabled={!status?.available || model.busy} onPress={replace}>{t('Replace captions')}</Button>
        <Button variant="secondary" agentHandle="captions-keep-before-generation" onPress={keep}>{t('Keep current captions')}</Button>
      </div>
    </div>}
    <CaptionJobStatus current={model.current} cancel={model.cancel} review={review}/>
    {model.monitoring && <LoadFailureNotice {...monitoringNotice(t, model.monitoring, model.monitoring.retry)}/>}
  </>;
}

export function useCaptionJob(project: Project, session: Session, jobs: Job[]) {
  const { api, stamp } = session;
  const invoke = useMountedInvoke(session.invoke);
  const statusRead = useReadState({ api, stamp, id: 'project.caption.status', args: '{}', schema: captionGenerationStatus });
  const [queued, setQueued] = useState<Job>();
  const [starting, setStarting] = useState(false);
  const seed = queued ?? latestCaptionJob(jobs, project.id);
  const saved = jobs.find(item => item.id === seed?.id);
  const { current, monitoring } = useVideoObservation(session, { id: seed?.id, saved: newerJob(seed, saved) });
  const { retry } = statusRead;
  useEffect(() => {
    const recheck = () => { void retry(); };
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [retry]);
  return {
    current,
    monitoring,
    status: statusRead.value ?? (statusRead.error ? { available: false } : undefined),
    busy: starting || jobPending(current),
    async start(replace?: true) {
      setStarting(true);
      try {
        const parsed = ids.safeParse(await invoke('studio.ids.new', { count: 1 })).data;
        if (!parsed) return;
        const value = await invoke('project.caption.generate', { jobId: parsed.ids[0], id: project.id, revision: project.revision, replace });
        const next = job.safeParse(value).data;
        if (next) setQueued(next);
      } finally { setStarting(false); }
    },
    async cancel() {
      if (!current) return;
      const next = job.safeParse(await invoke('video.job.cancel', { id: current.id })).data;
      if (next) setQueued(next);
    },
  };
}

function latestCaptionJob(jobs: Job[], projectId: string) {
  return jobs.reduce<Job | undefined>((best, item) => item.request.operation === 'generate_captions' &&
    item.request.projectId === projectId && (!best || item.updatedAt > best.updatedAt) ? item : best, undefined);
}

function CaptionJobStatus({ current, cancel, review }: { current?: Job; cancel(): void; review(cues: CaptionCue[]): void }) {
  const t = useT();
  if (!current) return null;
  if (jobPending(current)) return <div className="caption-confirm type-panel">
    <p role="status">{t(current.state === 'queued' ? 'Caption generation is queued.' : 'Writing captions…')}</p>
    <progress value={current.progress ?? undefined} max={1} aria-label={t('Caption progress')}/>
    <Button variant="secondary" agentHandle="captions-cancel-generation" onPress={cancel}>{t('Cancel job')}</Button>
  </div>;
  const result = current.result?.captions;
  return result ? <CaptionResult result={result} review={review}/>
    : <p role="status">{current.message ?? t('Caption generation did not finish.')}</p>;
}

function CaptionResult({ result, review }: { result: NonNullable<NonNullable<Job['result']>['captions']>; review(cues: CaptionCue[]): void }) {
  const t = useT();
  return <div className="caption-confirm type-panel">
    <p role="status">{result.savedRevision === null
      ? t('The project changed while captions were being written. Review the generated cues before saving them.')
      : t('Saved {count} caption cues.', { count: result.cues.length })}</p>
    {result.failedPieces > 0 && <p>{t('Some audio could not be transcribed.')}</p>}
    {result.savedRevision === null && <Button variant="secondary" agentHandle="captions-review-generated" onPress={() => review(result.cues)}>{t('Review generated cues')}</Button>}
  </div>;
}
