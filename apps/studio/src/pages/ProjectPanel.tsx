import { Button } from '@jini-ai/ui-kit/react';
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { linkedAsset, projectFrameRate, renderPresets, type Job, type Project, type ProjectItem, type ProjectTrack, type RationalTime } from '@sanaa/contracts';
import { EmptyState, IndexIntro } from '../shared/page-chrome.js';
import { Fields } from '../shared/controls.js';
import type { Session } from '../shared/hooks.js';
import { useProjects } from './project-model.js';
import { ProjectCaptions } from './ProjectCaptions.js';
import type { useProxy } from './project-proxy.js';
import { ProjectPreview } from './ProjectPreview.js';
import { ProjectTimeline } from './ProjectTimeline.js';
import { clipAtPlayhead, nearestFrame, previewPosition, timelineItem, timelineModel, timelinePlayhead } from './timeline/model.js';
import { ReadError } from '../shared/read-error.js';
import type { MenuItem } from '../shell/menus.js';
import { usePageMenu } from '../shell/page-slots.js';

type Model = ReturnType<typeof useProjects>;
type PreviewContext = { showJob(id: string): void; session: Session; jobs: Job[]; canProxy?: boolean; usePreview?: typeof useProxy };
export function ProjectPanel({ useProject = useProjects, ...context }: PreviewContext & { useProject?: typeof useProjects }) {
  const model = useProject(context.session, context.showJob);
  return <div className="type-panel">
    <ProjectToolbar model={model}/>
    <ReadError reads={model.failures}/>
    {model.active ? <ProjectContents key={model.active.id} model={model} active={model.active} context={context}/> :
      <EmptyState icon="layout-line" title="Open a video project" detail="Import an OpenTimelineIO file to work with tracks and clips."/>}
  </div>;
}

function ProjectToolbar({ model }: { model: Model }) {
  const { t, list, id, select, pickFile, active, exportFile, remove } = model;
  const file = useRef<HTMLInputElement>(null);
  const browse = () => file.current?.click();
  usePageMenu({ file: projectFileMenu(model, browse) });
  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (picked) void pickFile(picked);
  };
  return <div className="panel toolbar">
    <input ref={file} type="file" name="projectFile" accept=".otio,application/json" hidden onChange={upload}/>
    <button type="button" className="button-primary" onClick={browse}>{t('Import OTIO')}</button>
    {list.length > 0 && <label>{t('Saved project')}<select value={id} onChange={event => select(event.currentTarget.value)}>
      {!id && <option value="">{t('Choose a project')}</option>}
      {list.map(row => <option key={row.id} value={row.id}>{row.name || t('Untitled project')}</option>)}
    </select></label>}
    {active && <Button variant="secondary" agentHandle="project-export" onPress={exportFile}>{t('Export OTIO')}</Button>}
    {active && <Button variant="secondary" agentHandle="project-delete" onPress={remove}>{t('Delete project')}</Button>}
  </div>;
}

export function projectFileMenu({ t, active, exportFile }: Pick<Model, 't' | 'active' | 'exportFile'>, browse: () => void): MenuItem[] {
  return [
    { id: 'project.import', label: t('Import OTIO'), run: browse },
    { id: 'project.export', label: t('Export OTIO'), run: exportFile, disabled: !active },
  ];
}

function ProjectContents({ model, active, context }: { model: Model; active: Project; context: PreviewContext }) {
  const { t } = model;
  const edit = useProjectCursor(active, model);
  const selected = edit.clips.find(clip => clip.key === edit.model.selected) ?? edit.clips[0];
  return <>
    <section className="panel type-panel">
      <div className="section-heading"><h2>{active.document.name || t('Untitled project')}</h2>
        <span className="index-count">{t('Revision')} {active.revision}</span>
      </div>
      <p>{active.document.tracks.length} {t('Tracks')} · {edit.clips.length} {t('Clips')}</p>
    </section>
    <ProjectTimeline current={active} session={context.session} media={model.media} model={edit.model}
      onSelect={edit.select} onSeek={edit.seek} onSaved={edit.save}/>
    {edit.preview?.asset && edit.preview.trackKind === 'Video' && !edit.preview.missing && <ProjectPreview key={edit.preview.key + ':' + edit.preview.asset}
      assetId={edit.preview.asset} item={edit.preview.item} atMs={edit.atMs} {...context}/>}
    {selected && <ProjectLink model={model} active={active} clips={edit.clips} selected={selected} select={edit.select}/>}
    <ProjectCaptions project={active} session={context.session} jobs={context.jobs}/>
    <section className="panel type-panel">
      <Fields button="Render MP4" once onSubmit={model.render}>
        <label>{t('Render preset')}<select name="preset">
          {Object.entries(renderPresets).map(([id, preset]) =>
            <option key={id} value={id}>{t(preset.description)} · {preset.width} × {preset.height}</option>)}
        </select></label>
        <label><input type="checkbox" name="burnCaptions"/>{t('Burn captions into video')}</label>
        <p>{t('Only Audio tracks supply sound. Saved captions also appear as an SRT file in the Library.')}</p>
      </Fields>
    </section>
  </>;
}

function useProjectCursor(active: Project, projectModel: Model) {
  const clips = useMemo(() => clipChoices(active.document, projectModel.links), [active.document, projectModel.links]);
  const [choice, selectKey] = useState(clips[0]?.key);
  const [playhead, seek] = useState<RationalTime>({ value: 0, rate: projectFrameRate(active.document) });
  const layout = useMemo(() => timelineModel(active.document, { playhead: { value: 0, rate: projectFrameRate(active.document) } }), [active.document]);
  const model = { ...layout, selected: choice, playhead: timelinePlayhead(layout, playhead) };
  const select = (key?: string) => {
    selectKey(key);
    const clip = timelineItem(model, key);
    if (clip) seek(nearestFrame(clip.start, model.rate));
  };
  const save = (next: Project, key?: string) => {
    projectModel.accept(next);
    selectKey(key);
  };
  const position = clipAtPlayhead(model) ?? timelineItem(model, choice);
  const preview = clips.find(clip => clip.key === position?.key);
  const atMs = preview && position ? previewPosition({ item: preview.item, start: position.start, at: model.playhead }) : undefined;
  return { model, clips, preview, atMs, select, seek, save };
}

type ClipChoice = { key: string; name: string; item: ProjectItem; asset?: string; trackKind: ProjectTrack['kind']; missing: boolean };

function clipChoices(document: Project['document'], links: Model['links']): ClipChoice[] {
  const missing = new Map(links?.map(link => [link.track + ':' + link.item, link]));
  return document.tracks.flatMap((lane, track) => lane.items.flatMap((item, index) => {
    if (item.kind !== 'clip') return [];
    const key = track + ':' + index;
    const asset = linkedAsset(item.metadata);
    const prior = missing.get(key);
    return [{ key, name: item.name, item, asset, trackKind: lane.kind, missing: prior?.assetId === asset && prior?.state === 'missing' }];
  }));
}

function clipLinkStatus(clip: ClipChoice, t: Model['t']) {
  if (clip.missing) return t('Missing media');
  if (clip.asset) return t('Linked');
  return t('Unlinked');
}

function ProjectLink({ model, active, clips, selected, select }: {
  model: Model; active: Project; clips: ClipChoice[]; selected: ClipChoice; select: (key: string) => void;
}) {
  const { t, media, audio, link } = model;
  const choices = selected.trackKind === 'Audio' ? [...audio, ...media.filter(asset => !asset.probe.videoCodec || asset.probe.audioCodec)] : media;
  const available = choices.filter(asset => !selected.missing || asset.id !== selected.asset);
  const replacement = available.some(asset => asset.id === selected.asset);
  return <section className="panel type-panel">
    <IndexIntro title="Relink clip media" detail="Choose a Library asset for the selected clip."/>
    <Fields button="Save clip link" onSubmit={link} key={active.revision + ':' + selected.key}>
      <label>{t('Project clip')}<select name="clip" value={selected.key} onChange={event => select(event.currentTarget.value)}>
        {clips.map(clip => <option key={clip.key} value={clip.key}>{clip.name || t('Untitled clip')} · {clipLinkStatus(clip, t)}</option>)}
      </select></label>
      <label>{t('Library asset')}<select name="assetId" defaultValue={selected.asset ?? ''}>
        <option value="">{t('Unlinked')}</option>
        {selected.asset && !replacement && <option value={selected.asset}>{clipLinkStatus(selected, t)}</option>}
        {available.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select></label>
    </Fields>
  </section>;
}
