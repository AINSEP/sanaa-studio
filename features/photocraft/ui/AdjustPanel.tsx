import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { ProgressCard, RemixIcon } from '@jini-ai/ui';
import type { CanvasInspectorPanelProps } from '@sanaa/contracts';
import { maxSide } from '../contracts.js';
import { photoCopy, type PhotoCopy } from './copy.js';
import { usePhotoPanel } from './hooks.js';
import { blocked, changed, editSize, previewFilter, progressData, sliderRanges, type Sliders } from './view-model.js';

type Model = ReturnType<typeof usePhotoPanel>;
const names = Object.keys(sliderRanges) as (keyof Sliders)[];
const previewStyle = { display: 'block', width: '100%', maxHeight: '10rem', objectFit: 'contain', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)', background: 'var(--surface)' } as const;
const row = { display: 'flex', gap: '.4rem', flexWrap: 'wrap' } as const;

/**
 * PhotoCraft's Adjust panel. Sliders preview locally with a CSS filter on the Library image and never call the engine;
 * Apply, Crop, Resize and Export each save a new Library image through PhotoCraft's tools and leave the original alone.
 */
export function AdjustPanel({ context }: CanvasInspectorPanelProps) {
  const { t } = context;
  const copy = photoCopy(t);
  const model = usePhotoPanel(context);
  const image = context.selectedImage;
  const reason = blocked({ image, ready: model.ready, job: model.job, copy });
  return <div className="photo-panel" style={{ display: 'grid', gap: '.55rem' }}>
    {image && !image.missing && <img src={context.assetUrl(image.assetId)} alt={copy.preview} style={{ ...previewStyle, filter: previewFilter(model.sliders) }}/>}
    <p className="inspector-hint" role="status">
      <RemixIcon name={reason ? 'information-line' : 'magic-line'} size={14} aria-hidden="true"/> {reason ?? copy.hint}
    </p>
    <fieldset className="fields" disabled={reason !== undefined} style={{ border: 0, padding: 0, margin: 0 }}>
      {names.map(name => <Slider key={name} name={name} text={copy[name]} value={model.sliders[name]} slide={model.slide}/>)}
      <div style={row}>
        <button type="button" className="button button-primary" disabled={!changed(model.sliders)} onClick={model.apply}>{copy.apply}</button>
        <button type="button" className="button" disabled={!changed(model.sliders)} onClick={model.reset}>{copy.reset}</button>
      </div>
    </fieldset>
    {model.job && <JobStatus model={model} copy={copy}/>}
    {image && <EditForms key={image.assetId} size={editSize(image, model.oriented)} model={model} copy={copy} disabled={reason !== undefined}/>}
  </div>;
}

function Slider({ name, text, value, slide }: { name: keyof Sliders; text: string; value: number; slide: (event: ChangeEvent<HTMLInputElement>) => void }) {
  const [min, max] = sliderRanges[name];
  return <label>
    <span style={{ display: 'flex', justifyContent: 'space-between' }}>{text}<output>{value}</output></span>
    <input type="range" name={name} min={min} max={max} step={1} value={value} onChange={slide}/>
  </label>;
}

function JobStatus({ model, copy }: { model: Model; copy: PhotoCopy }) {
  const job = model.job!;
  const live = job.state === 'queued' || job.state === 'running';
  return <div style={{ display: 'grid', gap: '.4rem' }}>
    <ProgressCard data={progressData(job, copy)}/>
    {live && <button type="button" className="button" onClick={model.cancel}>{copy.cancel}</button>}
  </div>;
}

/** Crop, resize and export as small forms, prefilled from the engine-oriented size when it is known. */
function EditForms({ size, model, copy, disabled }: { size: { width?: number; height?: number }; model: Model; copy: PhotoCopy; disabled: boolean }) {
  return <>
    <EditForm title={copy.crop} disabled={disabled} submit={model.crop}>
      <Whole name="x" text={copy.x} start={0}/><Whole name="y" text={copy.y} start={0}/>
      <Whole name="width" text={copy.width} start={size.width}/><Whole name="height" text={copy.height} start={size.height}/>
    </EditForm>
    <EditForm title={copy.resize} disabled={disabled} submit={model.resize}>
      <Whole name="width" text={copy.width} start={size.width} min={1}/><Whole name="height" text={copy.height} start={size.height} min={1}/>
    </EditForm>
    <EditForm title={copy.export} disabled={disabled} submit={model.exportCopy}>
      <label>{copy.format}<select name="format" defaultValue="png"><option value="png">PNG</option><option value="jpeg">JPEG</option><option value="webp">WebP</option></select></label>
      <Whole name="quality" text={copy.quality} start={90} min={1} max={100}/>
    </EditForm>
  </>;
}

function EditForm({ title, disabled, submit, children }: { title: string; disabled: boolean; submit: (event: FormEvent<HTMLFormElement>) => void; children: ReactNode }) {
  return <details>
    <summary>{title}</summary>
    <form className="fields" onSubmit={submit}>
      <fieldset disabled={disabled} style={{ display: 'grid', gap: '.55rem', border: 0, padding: 0, margin: 0 }}>
        {children}<button type="submit" className="button">{title}</button>
      </fieldset>
    </form>
  </details>;
}

function Whole({ name, text, start, min = 0, max = maxSide }: { name: string; text: string; start?: number; min?: number; max?: number }) {
  return <label>{text}<input type="number" name={name} required min={min} max={max} step={1} defaultValue={start}/></label>;
}
