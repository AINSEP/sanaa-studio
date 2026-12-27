import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Children, isValidElement, type ChangeEvent, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { Refusal } from '@sanaa/contracts';
import { cropInput } from '../contracts.js';
import { catalogPlan, cropPlan } from '../src/plan.js';
import { photoCopy } from '../ui/copy.js';
import { EditForms, type EditActions } from '../ui/EditForms.js';
import { draftForAsset } from '../ui/hooks.js';
import { editSize } from '../ui/view-model.js';

const copy = photoCopy(key => key);
const actions: EditActions = { crop: () => undefined, resize: () => undefined, exportCopy: () => undefined };
type FormProps = { title: string; children: ReactNode; submit(event: FormEvent<HTMLFormElement>): void };
type Input = { name?: string; min?: number; max?: number; value?: unknown; defaultValue?: unknown; onChange?: (event: ChangeEvent<HTMLInputElement>) => void; children?: ReactNode };
type Draft = Parameters<typeof EditForms>[0]['draft'];
const untouched: Draft = { values: {}, change: () => undefined, cropError: false, setCropError: () => undefined };

function forms(size: { width?: number; height?: number }, draft = untouched, handlers = actions) {
  return Children.toArray(EditForms({ size, actions: handlers, copy, disabled: false, draft }).props.children) as ReactElement<FormProps>[];
}

function inputs(children: ReactNode): Input[] {
  return Children.toArray(children).flatMap(child => {
    if (!isValidElement<Input>(child)) return [];
    if (typeof child.type === 'function') return inputs((child.type as (props: unknown) => ReactNode)(child.props));
    return child.type === 'input' ? [child.props] : inputs(child.props.children);
  });
}

function fields(children: ReactNode) {
  return Object.fromEntries(inputs(children).map(field => [field.name, field.value ?? field.defaultValue]));
}

function byTitle(shown: ReactElement<FormProps>[], title: string) {
  const found = shown.find(form => form.props.title === title);
  assert.ok(found, title);
  return found;
}

const cropValues = (shown: ReactElement<FormProps>[]) => fields(byTitle(shown, copy.crop).props.children) as { x: number; y: number; width: number; height: number };

test('an untouched crop or resize form takes the oriented size once the delayed inspection lands', () => {
  const stored = { width: 40, height: 30 };
  const oriented = { width: 30, height: 40 };
  const mounted = forms(editSize(stored));
  const answered = forms(editSize(stored, oriented));
  assert.deepEqual(fields(byTitle(mounted, copy.crop).props.children), { x: 0, y: 0, width: 40, height: 30 });
  assert.deepEqual(fields(byTitle(answered, copy.crop).props.children), { x: 0, y: 0, width: 30, height: 40 });
  assert.deepEqual(fields(byTitle(answered, copy.resize).props.children), { width: 30, height: 40 });
  assert.equal(byTitle(mounted, copy.crop).key, byTitle(answered, copy.crop).key, 'Crop stays mounted during inspection.');
  assert.equal(byTitle(mounted, copy.resize).key, byTitle(answered, copy.resize).key, 'Resize stays mounted during inspection.');
  assert.equal(byTitle(mounted, copy.export).key, byTitle(answered, copy.export).key, 'Export keeps what was typed.');
  const image = { assetId: randomUUID(), name: 'Beach.png', path: '/library/blob', mime: 'image/png', width: 30, height: 40 };
  const target = { id: randomUUID(), assetId: image.assetId };
  assert.doesNotThrow(() => cropPlan(cropInput.parse({ ...target, ...cropValues(answered) }), image), 'The untouched oriented submit plans.');
  assert.throws(() => cropPlan(cropInput.parse({ ...target, ...cropValues(mounted) }), image), (error: unknown) => error instanceof Refusal, 'The stale untouched submit is refused.');
});

test('delayed inspection preserves entered crop offsets and a different asset starts with fresh defaults', () => {
  const stored = { width: 40, height: 30 };
  const oriented = { width: 30, height: 40 };
  const draft: Draft = { ...untouched, change: (kind, name, value) => {
    draft.values = { ...draft.values, [kind]: { ...draft.values[kind], [name]: value } };
  } };
  const mounted = byTitle(forms(stored, draft), copy.crop);
  const left = inputs(mounted.props.children).find(field => field.name === 'x');
  assert.ok(left?.onChange);
  left.onChange({ currentTarget: { value: '5' } } as ChangeEvent<HTMLInputElement>);
  const answered = byTitle(forms(editSize(stored, oriented), draft), copy.crop);
  assert.equal(answered.key, mounted.key);
  assert.deepEqual(fields(answered.props.children), { x: '5', y: 0, width: 25, height: 40 });
  const selected = draftForAsset({ assetId: 'old', values: draft.values }, 'new');
  assert.deepEqual(cropValues(forms(stored, { ...draft, values: selected.values })), { x: 0, y: 0, width: 40, height: 30 });
});

test('a panorama crop past pixel 8,192 submits and zero or out-of-bounds spans are blocked', () => {
  const size = { width: 10_000, height: 1_000 };
  const draft: Draft = {
    ...untouched, values: { crop: { x: '9000', y: '0', width: '500', height: '500' } },
    setCropError: invalid => { draft.cropError = invalid; },
  };
  let prevented = 0;
  const event = { preventDefault: () => { prevented++; } } as FormEvent<HTMLFormElement>;
  const submissions: FormEvent<HTMLFormElement>[] = [];
  const views = () => forms(size, draft, { ...actions, crop: submitted => { submissions.push(submitted); } });
  const form = () => byTitle(views(), copy.crop);
  const bounds = inputs(form().props.children).map(({ name, min, max }) => [name, min, max]);
  assert.deepEqual(bounds, [['x', 0, 9_999], ['y', 0, 999], ['width', 1, 1_000], ['height', 1, 1_000]]);
  assert.deepEqual(cropValues(views()), { x: '9000', y: '0', width: '500', height: '500' });
  form().props.submit(event);
  assert.deepEqual(submissions, [event]);
  assert.equal(prevented, 0);
  assert.equal(draft.cropError, false);

  for (const invalid of [{ width: '0' }, { height: '0' }, { width: '1001' }, { x: '10000' }]) {
    const crop = draft.values.crop;
    draft.values.crop = { ...crop, ...invalid };
    form().props.submit(event);
    assert.equal(draft.cropError, true);
    draft.values.crop = crop;
  }
  assert.deepEqual(submissions, [event]);
  assert.equal(prevented, 4);
  draft.values.crop = { width: '16385', height: '16385' };
  byTitle(forms({}, draft, { ...actions, crop: submitted => { submissions.push(submitted); } }), copy.crop).props.submit(event);
  assert.deepEqual(submissions, [event]);
  assert.equal(prevented, 5);
  const error = Children.toArray(form().props.children).find(child =>
    isValidElement<{ role?: string }>(child) && child.props.role === 'alert');
  assert.ok(isValidElement(error));
  assert.deepEqual(error.props, { role: 'alert', 'data-code': 'invalid_input', children: copy.cropBounds });
});

test('a command edit is named after its command, and a chain of commands stays "edited"', () => {
  const image = { mime: 'image/png', width: 40, height: 30 } as Parameters<typeof catalogPlan>[1];
  const step = (command: string) => ({ command, params: {} });
  const suffix = (...commands: string[]) => catalogPlan({ id: randomUUID(), assetId: randomUUID(), stripMetadata: true, steps: commands.map(step) }, image).suffix;
  assert.equal(suffix('image.adjustments.invert'), 'invert');
  assert.equal(suffix('image.imageRotation.flipCanvasHorizontal'), 'flip-canvas-horizontal');
  assert.equal(suffix('image.adjustments.invert', 'layer.duplicate'), 'edited');
});
