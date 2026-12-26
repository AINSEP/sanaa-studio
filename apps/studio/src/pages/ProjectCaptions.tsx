import { Button } from '@jini-ai/ui-kit/react';
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useT } from '@jini-ai/ui';
import { projectTextExport, captionCues, captionCueLimit, captionTextLimit, captionTimeLimit, projectCaptionData, captionTrack,
  type CaptionCue, type CaptionKind, type Job, type Project } from '@sanaa/contracts';
import { IndexIntro } from '../shared/page-chrome.js';
import type { Session } from '../shared/hooks.js';
import { downloadProjectText, fileStem } from '../shared/project-download.js';
import { ProjectCaptionGeneration } from './ProjectCaptionGeneration.js';

type DraftCue = { key: string; startMs: string; endMs: string; text: string };
type ImportFile = { file: File; kind: CaptionKind };
const draft = (cue: CaptionCue): DraftCue => ({ key: crypto.randomUUID(), startMs: String(cue.startMs), endMs: String(cue.endMs), text: cue.text });
const format = (file: File) => file.name.toLowerCase().endsWith('.vtt') ? 'vtt' : 'srt';

export function ProjectCaptions({ project, session, jobs }: { project: Project; session: Session; jobs: Job[] }) {
  const t = useT();
  const { invoke, setNotice } = session;
  const model = useCaptionDrafts(project);
  const { rows, dirty } = model;
  const location = { id: project.id, revision: project.revision };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cues = captionCues.safeParse(rows.map(({ startMs, endMs, text }) => ({ startMs: Number(startMs), endMs: Number(endMs), text })));
    if (!cues.success) { setNotice(t('Each caption needs text and an end after its start. Blank lines are not supported.')); return; }
    void invoke('project.caption.update', { ...location, cues: cues.data });
  };
  return <section className="panel type-panel">
    <IndexIntro title="Captions" detail="Edit one project caption track. Times are relative to the start of the project."/>
    <CaptionFiles key={JSON.stringify(projectCaptionData(project.document.metadata))} {...{ project, session }}/>
    <ProjectCaptionGeneration {...{ project, session, jobs }} hasCaptions={model.hasCaptions} review={model.review}/>
    <form className="type-panel" onSubmit={save}>
      {!rows.length && <p className="muted">{t('No caption cues yet.')}</p>}
      {rows.map((row, index) => <CueEditor key={row.key} row={row} index={index} update={model.update} remove={model.remove}/>)}
      <div className="toolbar">
        <Button variant="secondary" agentHandle="captions-add-cue" onPress={model.add} disabled={rows.length >= captionCueLimit}>{t('Add cue')}</Button>
        <button type="submit" className="button-primary" disabled={!dirty}>{t('Save captions')}</button>
      </div>
    </form>
  </section>;
}

function useCaptionDrafts(project: Project) {
  const source = projectCaptionData(project.document.metadata);
  const key = JSON.stringify(source);
  const [saved, setSaved] = useState(() => captionDrafts(key, source));
  const draftState = saved.key === key ? saved : captionDrafts(key, source);
  if (saved !== draftState) setSaved(draftState);
  function change(update: (rows: DraftCue[]) => DraftCue[]) {
    setSaved(current => ({ ...current, dirty: true, rows: update(current.rows) }));
  }
  return {
    rows: draftState.rows, dirty: draftState.dirty, hasCaptions: draftState.hadCaptions || draftState.rows.length > 0,
    update: (key: string, patch: Partial<DraftCue>) => change(rows => rows.map(row => row.key === key ? { ...row, ...patch } : row)),
    add: () => change(rows => [...rows, draft({ startMs: 0, endMs: 1000, text: '' })]),
    remove: (key: string) => change(rows => rows.filter(row => row.key !== key)),
    review: (cues: CaptionCue[]) => change(() => cues.map(draft)),
  };
}

function captionDrafts(key: string | undefined, source: unknown) {
  const rows = captionTrack.safeParse(source).data?.cues.map(draft) ?? [];
  return { key, rows, dirty: false, hadCaptions: rows.length > 0 };
}

function CueEditor({ row, index, update, remove }: {
  row: DraftCue; index: number; update: (key: string, patch: Partial<DraftCue>) => void; remove: (key: string) => void;
}) {
  const t = useT();
  return <fieldset className="caption-cue">
    <legend>{t('Cue')} {index + 1}</legend>
    <label>{t('Start (ms)')}<input type="number" required min={0} max={captionTimeLimit} value={row.startMs}
      onChange={event => update(row.key, { startMs: event.currentTarget.value })}/></label>
    <label>{t('End (ms)')}<input type="number" required min={1} max={captionTimeLimit} value={row.endMs}
      onChange={event => update(row.key, { endMs: event.currentTarget.value })}/></label>
    <label className="caption-copy">{t('Cue text')}<textarea rows={2} maxLength={1000} required value={row.text}
      onChange={event => update(row.key, { text: event.currentTarget.value })}/></label>
    <Button variant="secondary" agentHandle={'captions-remove-' + row.key} onPress={() => remove(row.key)}>{t('Remove cue')}</Button>
  </fieldset>;
}

function CaptionFiles({ project, session }: { project: Project; session: Session }) {
  const t = useT();
  const { invoke, setNotice } = session;
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<ImportFile>();
  const browse = () => input.current?.click();
  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (file.size > captionTextLimit) { setNotice(t('The caption file exceeds 48 KiB.')); return; }
    setPending({ file, kind: format(file) });
  };
  const replace = async () => {
    if (!pending) return;
    try {
      await invoke('project.caption.import', { id: project.id, revision: project.revision, kind: pending.kind,
        text: await pending.file.text(), replace: true });
    } catch { setNotice(t('Studio could not read the caption file.')); }
  };
  const download = async (kind: CaptionKind) => {
    const result = projectTextExport.safeParse(await invoke('project.caption.export', { id: project.id, kind }));
    if (result.success) {
      downloadProjectText(result.data.text, fileStem(project.document.name) + '.' + kind, kind === 'vtt' ? 'text/vtt' : 'application/x-subrip');
    }
  };
  return <>
    <div className="toolbar">
      <input ref={input} type="file" name="captionFile" accept=".srt,.vtt,text/vtt" hidden onChange={choose}/>
      <Button variant="secondary" agentHandle="captions-import" onPress={browse}>{t('Import caption file')}</Button>
      <Button variant="secondary" agentHandle="captions-export-srt" onPress={() => download('srt')}>{t('Export SRT')}</Button>
      <Button variant="secondary" agentHandle="captions-export-vtt" onPress={() => download('vtt')}>{t('Export WebVTT')}</Button>
    </div>
    {pending && <div className="caption-confirm type-panel">
      <p><strong>{pending.file.name}</strong> · {t('Importing replaces the saved cues and any unsaved edits.')}</p>
      <div className="toolbar"><Button variant="secondary" agentHandle="captions-replace-import" onPress={replace}>{t('Replace captions')}</Button>
        <Button variant="secondary" agentHandle="captions-keep-current" onPress={() => setPending(undefined)}>{t('Keep current captions')}</Button></div>
    </div>}
  </>;
}
