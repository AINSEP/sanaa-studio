import { useLibraryAssets } from '../shared/library-reads.js';
import { useEffect, useEffectEvent, useState } from 'react';
import { project, projectList, projectMediaLinkList, projectRenderStart, projectTextExport, renderPresetId, type Project } from '@sanaa/contracts';
import { useT } from '@jini-ai/ui';
import { field } from '../shared/controls.js';
import { newestCopy } from '../shared/newest-copy.js';
import { downloadProjectText, fileStem } from '../shared/project-download.js';
import { ReadFailure, type ReadState, type Session, useReadState } from '../shared/hooks.js';
import { useSavedList } from '../shared/saved-list-read.js';

export function useProjects(session: Session, showJob: (id: string) => void) {
  const { api, invoke, stamp, setNotice, setSuccess } = session;
  const t = useT();
  const [picked, select] = useState<string>();
  const listRead = useSavedList({ api, id: 'project.list', schema: projectList, stamp }), list = listRead.value ?? [];
  const id = picked ?? list[0]?.id;
  const [saved, accept] = useState<Project>();
  const loadedRead = useReadState({ api, id: 'project.get', args: JSON.stringify({ id }), schema: project, stamp, enabled: !!id }), loaded = loadedRead.value;
  const active = newestCopy(id, loaded, saved);
  useLeaveDeleted({ picked, shown: active?.id, select, accept, say: () => setSuccess(t('This project was deleted.')), listRead, loadedRead });
  const mediaRead = useLibraryAssets({ api, stamp, kind: 'video' }), media = mediaRead.value?.items ?? [];
  const audioRead = useLibraryAssets({ api, stamp, kind: 'audio' }), audio = audioRead.value?.items ?? [];
  const linksRead = useReadState({ api, id: 'project.media.links', args: JSON.stringify({ id }), schema: projectMediaLinkList, stamp, enabled: !!id }), links = linksRead.value;
  return {
    list, id, active, media, audio, links, select, t, accept, failures: [listRead, loadedRead, mediaRead, audioRead, linksRead],
    async pickFile(file: File) {
      // The server's projectTextBytes budget, so a larger file is not read into the page first.
      if (file.size > 32 * 1024 ** 2) { setNotice(t('The project file exceeds 32 MiB.')); return; }
      try {
        const result = project.safeParse(await invoke('project.import', { id: crypto.randomUUID(), text: await file.text() }));
        if (result.success) select(result.data.id);
      } catch { setNotice(t('Studio could not read the project file.')); }
    },
    async remove() {
      if (active) await invoke('project.delete', { id: active.id, revision: active.revision });
    },
    async exportFile() {
      if (!active) return;
      const result = projectTextExport.safeParse(await invoke('project.export', { id: active.id }));
      if (result.success) downloadProjectText(result.data.text, fileStem(active.document.name) + '.otio', 'application/json');
    },
    async render(data: FormData) {
      if (!active) return;
      const result = projectRenderStart.safeParse(await invoke('project.render', renderInput(active, data)));
      if (result.success) showJob(result.data.jobId);
    },
    async link(data: FormData) {
      if (!active) return;
      const [track, item] = field(data, 'clip').split(':').map(Number);
      const assetId = field(data, 'assetId') || null;
      const locator = { id: active.id, revision: active.revision, track, item, assetId };
      const result = assetId ? await invoke('media.relink', { collection: 'project', ...locator }) : await invoke('project.clip.link', locator);
      const updated = project.safeParse(result).data;
      if (updated) accept(updated);
    },
  };
}

type Listed = Pick<ReadState<{ id: string }[]>, 'value' | 'error'>;

/** The open project is gone: not listed and not readable. Both, so one just imported and not yet listed stays open. */
export function projectGone(opened: string | undefined, listRead: Listed, loadedRead: Pick<Listed, 'error'>) {
  if (!opened || !(loadedRead.error instanceof ReadFailure) || loadedRead.error.code !== 'not_found' || listRead.error || !listRead.value) return false;
  return !listRead.value.some(row => row.id === opened);
}

/**
 * A project deleted by the assistant or elsewhere leaves nothing open, says so, and keeps the list of saved projects.
 * The first one, opened without a pick, is named as the pick, so that another never silently takes its place.
 */
function useLeaveDeleted({ picked, shown, select, accept, say, listRead, loadedRead }: {
  picked?: string; shown?: string; select(id: string): void; accept(project: undefined): void; say(): void;
  listRead: Listed; loadedRead: Pick<Listed, 'error'>;
}) {
  useEffect(() => { if (picked === undefined && shown) select(shown); }, [picked, shown, select]);
  const gone = projectGone(picked, listRead, loadedRead);
  const leave = useEffectEvent(() => {
    select('');
    accept(undefined);
    say();
  });
  useEffect(() => { if (gone) leave(); }, [gone]);
}

export function renderInput({ id, revision }: Pick<Project, 'id' | 'revision'>, data: FormData) {
  return { id, revision, preset: renderPresetId.parse(field(data, 'preset')), burnCaptions: data.has('burnCaptions') };
}
