import { useCallback, useEffect, useMemo, useState } from 'react';
import { editorBasePath, engineJob, type CraftEditorPage, type EngineJob } from '@sanaa/contracts';
import { fileInstalled } from '../shared/api.js';
import { useHostReads, useMountedFollow, type Session } from '../shared/hooks.js';
import { useFollowJob } from '../shared/job-follower.js';
import { engineJobTool, engineJobUpdate } from '../shared/engine-job.js';

export type EditorFiles = 'checking' | 'ready' | 'absent';

const editorSource = (site: CraftEditorPage) => editorBasePath(site) + site.entry + (site.query ? '?' + site.query : '');

/** Whether the pinned web files are installed, and the module download that installs them. */
export function useEditorFiles(site: CraftEditorPage, session: Session) {
  const [files, setFiles] = useState<EditorFiles>('checking');
  const [job, setJob] = useState<EngineJob>();
  const { followJob } = useHostReads(session.api, session.refresh);
  const source = editorSource(site);
  const state = job?.state;
  const check = useMemo(() => ({ source, state }), [source, state]);
  useEffect(() => {
    let current = true;
    void fileInstalled(check.source).then(found => { if (current) setFiles(found ? 'ready' : 'absent'); });
    return () => { current = false; };
  }, [check]);
  const follow = useMountedFollow(followJob);
  const monitoring = useFollowJob({ follow, tool: engineJobTool, id: state === 'running' ? job?.id : undefined, seed: job, onUpdate(value) {
    const next = engineJobUpdate.safeParse(value).data;
    if (next) setJob(next);
  } });
  const { invoke } = session;
  const install = useCallback(async () => {
    const started = engineJob.safeParse(await invoke('modules.engine.install', { id: site.moduleId }));
    if (started.success) setJob(started.data);
  }, [invoke, site.moduleId]);
  return { files, job, monitoring, install, source };
}
