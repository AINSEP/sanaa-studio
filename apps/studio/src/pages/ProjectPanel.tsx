import { useRef, useState, type ChangeEvent } from 'react';
import { linkedAsset, renderPresets, type Job, type Project, type ProjectItem } from '@sanaa/contracts';
import { EmptyState, IndexIntro } from '../shared/page-chrome.js';
import { Fields } from '../shared/controls.js';
import type { Session } from '../shared/hooks.js';
import { useProjects } from './project-model.js';
import { ProjectCaptions } from './ProjectCaptions.js';
import { ProjectPreview } from './ProjectPreview.js';
import { ProjectTimeline } from './ProjectTimeline.js';

type Model = ReturnType<typeof useProjects>;
type PreviewContext = { showJob(id: string): void; session: Session; jobs: Job[]; canProxy?: boolean };
export function ProjectPanel(context: PreviewContext) {
  const model = useProjects(context.session, context.showJob);
  return <div className="type-panel">
    <ProjectToolbar model={model}/>
    {model.active ? <ProjectContents key={model.active.id} model={model} active={model.active} context={context}/> :
      <EmptyState icon="layout-line" title="Open a video project" detail="Import an OpenTimelineIO file to work with tracks and clips."/>}
  </div>;
}

function ProjectToolbar({ model }: { model: Model }) {
  const { t, list, id, select, pickFile, active, exportFile } = model;
  const file = useRef<HTMLInputElement>(null);
  const browse = () => file.current?.click();
  const upload = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (picked) void pickFile(picked);
  };
  return <div className="panel toolbar">
    <input ref={file} type="file" name="projectFile" accept=".otio,application/json" hidden onChange={upload}/>
    <button type="button" className="button-primary" onClick={browse}>{t('Import OTIO')}</button>
    {list.length > 0 && <label>{t('Saved project')}<select value={id} onChange={event => select(event.currentTarget.value)}>
      {list.map(row => <option key={row.id} value={row.id}>{row.name || t('Untitled project')}</option>)}
    </select></label>}
    {active && <button type="button" onClick={exportFile}>{t('Export OTIO')}</button>}
  </div>;
}

function ProjectContents({ model, active, context }: { model: Model; active: Project; context: PreviewContext }) {
  const { t } = model;
  const [choice, select] = useState<string>();
  const clips = active.document.tracks.flatMap((lane, track) => lane.items.flatMap((item, index) =>
    item.kind === 'clip' ? [{ key: track + ':' + index, name: item.name, item, asset: linkedAsset(item.metadata) }] : []));
  const selected = clips.find(clip => clip.key === choice) ?? clips[0];
  return <>
    <section className="panel type-panel">
      <div className="section-heading"><h2>{active.document.name || t('Untitled project')}</h2>
        <span className="index-count">{t('Revision')} {active.revision}</span>
      </div>
      <p>{active.document.tracks.length} {t('Tracks')} · {clips.length} {t('Clips')}</p>
    </section>
    <ProjectTimeline tracks={active.document.tracks} selected={selected?.key} select={select}/>
    {selected?.asset && <ProjectPreview key={selected.key + ':' + selected.asset}
      assetId={selected.asset} item={selected.item} {...context}/>}
    {selected && <ProjectLink {...{ model, active, clips, selected, select }}/>}
    <ProjectCaptions key={active.revision} project={active} session={context.session}/>
    <section className="panel type-panel">
      <Fields button="Render MP4" onSubmit={model.render}>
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

type ClipChoice = { key: string; name: string; item: ProjectItem; asset?: string };
function ProjectLink({ model, active, clips, selected, select }: {
  model: Model; active: Project; clips: ClipChoice[]; selected: ClipChoice; select: (key: string) => void;
}) {
  const { t, media, link } = model;
  return <section className="panel type-panel">
    <IndexIntro title="Link Library video" detail="Imported media locations stay offline. Choose an existing Library video for the clip."/>
    <Fields button="Save clip link" onSubmit={link} key={active.revision + ':' + selected.key}>
      <label>{t('Project clip')}<select name="clip" value={selected.key} onChange={event => select(event.currentTarget.value)}>
        {clips.map(clip => <option key={clip.key} value={clip.key}>{clip.name || t('Untitled clip')} {clip.asset ? '· ' + t('Linked') : ''}</option>)}
      </select></label>
      <label>{t('Library video')}<select name="assetId" defaultValue={selected.asset ?? ''}>
        <option value="">{t('Unlinked')}</option>
        {media.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select></label>
    </Fields>
  </section>;
}
