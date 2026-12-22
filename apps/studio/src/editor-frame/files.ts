import { useCallback, useEffect, useState } from 'react';
import { editorBasePath, engineJob, type CraftEditorPage, type EngineJob } from '@sanaa/contracts';
import { fileInstalled } from '../shared/api.js';
import { useHostReads, type Session } from '../shared/hooks.js';

export type EditorFiles = 'checking' | 'ready' | 'absent';

export const editorSource = (site: CraftEditorPage) => editorBasePath(site) + site.entry + (site.query ? '?' + site.query : '');

/** Whether the pinned web files are installed, and the module download that installs them. */
export function useEditorFiles(site: CraftEditorPage, session: Session) {
  const [files, setFiles] = useState<EditorFiles>('checking');
  const [job, setJob] = useState<EngineJob>();
  const { followJob } = useHostReads(session.api, session.refresh);
  const source = editorSource(site);
  const state = job?.state;
  useEffect(() => {
    let current = true;
    void fileInstalled(source).then(found => { if (current) setFiles(found ? 'ready' : 'absent'); });
    return () => { current = false; };
  }, [source, state]);
  useJobUpdates(followJob, job?.id, setJob);
  const install = useCallback(async () => {
    const started = engineJob.safeParse(await session.invoke('modules.engine.install', { id: site.moduleId }));
    if (started.success) setJob(started.data);
  }, [session.invoke, site.moduleId]);
  return { files, job, install, source };
}

function useJobUpdates(followJob: ReturnType<typeof useHostReads>['followJob'], id: string | undefined, update: (job: EngineJob) => void) {
  useEffect(() => {
    if (id === undefined) return;
    return followJob('modules.engine.job.get', id, value => {
      const next = engineJob.safeParse(value);
      if (next.success) update(next.data);
    });
  }, [followJob, id, update]);
}
