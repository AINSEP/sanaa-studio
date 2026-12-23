import { useEffect, useState } from 'react';
import { asset, project, projectMediaLink, projectSummary, renderPresetId, type Project } from '@sanaa/contracts';
import { useT } from '@jini-ai/ui';
import { z } from 'zod';
import { field, listResponse } from '../shared/controls.js';
import { type ReadState, type Session, useReadState } from '../shared/hooks.js';

const projects = z.array(projectSummary);
const assets = listResponse(asset);
const mediaLinks = z.array(projectMediaLink);
const exported = z.object({ text: z.string() });
export function useProjects(session: Session, showJob: (id: string) => void) {
  const { api, invoke, stamp, setNotice, setSuccess } = session;
  const t = useT();
  const [picked, select] = useState<string>();
  const listRead = useReadState({ api, id: 'project.list', args: '{}', schema: projects, stamp }), list = listRead.value ?? [];
  const id = picked ?? list[0]?.id;
  const [saved, accept] = useState<Project>();
  const loadedRead = useReadState({ api, id: 'project.get', args: JSON.stringify({ id }), schema: project, stamp, enabled: !!id }), loaded = loadedRead.value;
  const active = latestProject({ id, saved, loaded });
  useLeaveDeleted({ picked, shown: active?.id, select, accept, say: () => setSuccess(t('This project was deleted.')), listRead, loadedRead });
  const mediaRead = useReadState({ api, id: 'library.list', args: '{"kind":"video","limit":100}', schema: assets, stamp }), media = mediaRead.value?.items ?? [];
  const audioRead = useReadState({ api, id: 'library.list', args: '{"kind":"audio","limit":100}', schema: assets, stamp }), audio = audioRead.value?.items ?? [];
  const linksRead = useReadState({ api, id: 'project.media.links', args: JSON.stringify({ id }), schema: mediaLinks, stamp, enabled: !!id }), links = linksRead.value;
  return {
    list, id, active, media, audio, links, select, t, accept, failures: [listRead, loadedRead, mediaRead, audioRead, linksRead],
    async pickFile(file: File) {
      if (file.size > 96 * 1024) { setNotice(t('The project file exceeds 96 KiB.')); return; }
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
      const result = exported.safeParse(await invoke('project.export', { id: active.id }));
      if (result.success) saveProjectText(result.data.text, fileStem(active.document.name) + '.otio', 'application/json');
    },
    async render(data: FormData) {
      if (!active) return;
      const result = z.object({ jobId: z.uuid() }).safeParse(await invoke('project.render', renderInput(active, data)));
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
  if (!opened || !loadedRead.error || listRead.error || !listRead.value) return false;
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
  useEffect(() => {
    if (!gone) return;
    select('');
    accept(undefined);
    say();
  }, [gone]); // `say` is built inline.
}

export function fileStem(name: string) {
  return name.trim().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '').slice(0, 100) || 'project';
}

export function saveProjectText(text: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderInput({ id, revision }: Pick<Project, 'id' | 'revision'>, data: FormData) {
  return { id, revision, preset: renderPresetId.parse(field(data, 'preset')), burnCaptions: data.has('burnCaptions') };
}

function latestProject({ id, saved, loaded }: { id?: string; saved?: Project; loaded?: Project }) {
  return saved && saved.id === id && saved.revision > (loaded?.revision ?? -1) ? saved : loaded;
}
