import type { FormEvent, ReactNode } from 'react';
import { maxSide } from '../contracts.js';
import type { PhotoCopy } from './copy.js';

/** The panel actions the edit forms submit. */
export type EditActions = {
  crop(event: FormEvent<HTMLFormElement>): void;
  resize(event: FormEvent<HTMLFormElement>): void;
  exportCopy(event: FormEvent<HTMLFormElement>): void;
};

/**
 * Crop, resize and export as small forms, prefilled from the engine-oriented size when it is known. Crop and resize
 * are keyed by that size, so when the inspection answers after they mounted, they mount again with the oriented
 * defaults instead of submitting the stored probe an untouched form still holds.
 */
export function EditForms({ size, actions, copy, disabled }: { size: { width?: number; height?: number }; actions: EditActions; copy: PhotoCopy; disabled: boolean }) {
  const oriented = (size.width ?? '?') + 'x' + (size.height ?? '?');
  return <>
    <EditForm key={'crop:' + oriented} title={copy.crop} disabled={disabled} submit={actions.crop}>
      <Whole name="x" text={copy.x} start={0}/><Whole name="y" text={copy.y} start={0}/>
      <Whole name="width" text={copy.width} start={size.width}/><Whole name="height" text={copy.height} start={size.height}/>
    </EditForm>
    <EditForm key={'resize:' + oriented} title={copy.resize} disabled={disabled} submit={actions.resize}>
      <Whole name="width" text={copy.width} start={size.width} min={1}/><Whole name="height" text={copy.height} start={size.height} min={1}/>
    </EditForm>
    <EditForm title={copy.export} disabled={disabled} submit={actions.exportCopy}>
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
