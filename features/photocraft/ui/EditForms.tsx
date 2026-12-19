import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { maxPixels, maxSide } from '../contracts.js';
import type { PhotoCopy } from './copy.js';

/** The panel actions the edit forms submit. */
export type EditActions = {
  crop(event: FormEvent<HTMLFormElement>): void;
  resize(event: FormEvent<HTMLFormElement>): void;
  exportCopy(event: FormEvent<HTMLFormElement>): void;
};

type EditKind = 'crop' | 'resize';
type EditField = 'x' | 'y' | 'width' | 'height';
type EditValues = Partial<Record<EditField, string>>;
export type EditDraft = Partial<Record<EditKind, EditValues>>;
type DraftControls = {
  values: EditDraft;
  change(kind: EditKind, name: EditField, value: string): void;
  cropError: boolean;
  setCropError(invalid: boolean): void;
};
type Size = { width?: number; height?: number };

/** Crop and resize keep their edited fields while inspection refreshes the untouched defaults. */
export function EditForms({ size, actions, copy, disabled, draft }: { size: Size; actions: EditActions; copy: PhotoCopy; disabled: boolean; draft: DraftControls }) {
  const crop = editFields('crop', draft);
  const [x, width] = cropAxis({ offset: crop('x', 0), span: draft.values.crop?.width, side: size.width });
  const [y, height] = cropAxis({ offset: crop('y', 0), span: draft.values.crop?.height, side: size.height });
  const submitCrop = (event: FormEvent<HTMLFormElement>) => {
    const valid = [x, y, width, height].every(validCropField) && Number(width.value) * Number(height.value) <= maxPixels;
    draft.setCropError(!valid);
    if (valid) actions.crop(event);
    else event.preventDefault();
  };
  const resize = editFields('resize', draft);
  return <>
    <EditForm title={copy.crop} disabled={disabled} submit={submitCrop} noValidate>
      <Whole {...x} text={copy.x}/><Whole {...y} text={copy.y}/>
      <Whole {...crop('width')} {...width} text={copy.width}/><Whole {...crop('height')} {...height} text={copy.height}/>
      {draft.cropError && <p role="alert" data-code="invalid_input">{copy.cropBounds}</p>}
    </EditForm>
    <EditForm title={copy.resize} disabled={disabled} submit={actions.resize}>
      <Whole {...resize('width', size.width)} text={copy.width} min={1}/><Whole {...resize('height', size.height)} text={copy.height} min={1}/>
    </EditForm>
    <EditForm title={copy.export} disabled={disabled} submit={actions.exportCopy}>
      <label>{copy.format}<select name="format" defaultValue="png"><option value="png">PNG</option><option value="jpeg">JPEG</option><option value="webp">WebP</option></select></label>
      <Whole name="quality" text={copy.quality} start={90} min={1} max={100}/>
    </EditForm>
  </>;
}

function EditForm({ title, disabled, submit, children, noValidate }: { title: string; disabled: boolean; submit: (event: FormEvent<HTMLFormElement>) => void; children: ReactNode; noValidate?: boolean }) {
  return <details>
    <summary>{title}</summary>
    <form className="fields" onSubmit={submit} noValidate={noValidate}>
      <fieldset disabled={disabled} style={{ display: 'grid', gap: '.55rem', border: 0, padding: 0, margin: 0 }}>
        {children}<button type="submit" className="button">{title}</button>
      </fieldset>
    </form>
  </details>;
}

type CropField = { value: string | number; min: number; max: number };

function cropAxis<T extends { value: string | number }>({ offset, span, side }: { offset: T; span?: string; side?: number }) {
  const remaining = side === undefined ? maxSide : Math.max(0, side - Math.max(0, Number(offset.value)));
  const max = Math.min(maxSide, remaining);
  return [
    { ...offset, min: 0, max: (side ?? maxPixels) - 1 },
    { value: span ?? (side === undefined ? '' : max), min: 1, max },
  ] as const;
}

function validCropField({ value, min, max }: CropField) {
  const pixels = Number(value);
  return value !== '' && Number.isInteger(pixels) && pixels >= min && pixels <= max;
}

function editFields(kind: EditKind, draft: DraftControls) {
  return (name: EditField, start?: number) => ({
    name,
    value: draft.values[kind]?.[name] ?? start ?? '',
    onChange: (event: ChangeEvent<HTMLInputElement>) => draft.change(kind, name, event.currentTarget.value),
  });
}

type WholeProps = {
  name: string; text: string; start?: number; min?: number; max?: number;
  value?: number | string; onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
};

function Whole({ name, text, start, min = 0, max = maxSide, value, onChange }: WholeProps) {
  return <label>{text}<input type="number" name={name} required min={min} max={max} step={1} defaultValue={start} value={value} onChange={onChange}/></label>;
}
