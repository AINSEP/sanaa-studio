import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { Refusal } from '@sanaa/contracts';
import { cropInput } from '../contracts.js';
import { cropPlan } from '../src/plan.js';
import { photoCopy } from '../ui/copy.js';
import { EditForms, type EditActions } from '../ui/EditForms.js';
import { editSize } from '../ui/view-model.js';

const copy = photoCopy(key => key);
const actions: EditActions = { crop: () => undefined, resize: () => undefined, exportCopy: () => undefined };
type FormProps = { title: string; children: ReactNode };
type Values = Record<string, unknown>;

/** The forms as the component returns them for one size, as React would mount them. */
function forms(size: { width?: number; height?: number }) {
  return Children.toArray(EditForms({ size, actions, copy, disabled: false }).props.children) as ReactElement<FormProps>[];
}

/** The default values of the inputs under `children`, by name: what an untouched form submits. */
function fields(children: ReactNode) {
  const found: Values = {};
  Children.forEach(children, child => {
    if (!isValidElement<{ name?: string; defaultValue?: unknown; children?: ReactNode }>(child)) return;
    const { name, defaultValue, children: nested } = child.props;
    if (typeof child.type === 'function') Object.assign(found, fields((child.type as (props: unknown) => ReactNode)(child.props)));
    else if (child.type === 'input' && name) found[name] = defaultValue;
    else Object.assign(found, fields(nested));
  });
  return found;
}

function byTitle(shown: ReactElement<FormProps>[], title: string) {
  const found = shown.find(form => form.props.title === title);
  assert.ok(found, title);
  return found;
}

const cropValues = (shown: ReactElement<FormProps>[]) => fields(byTitle(shown, copy.crop).props.children) as { x: number; y: number; width: number; height: number };

/**
 * The inspection answers after the forms mounted: `editSize` first takes the stored probe (40×30) and later the
 * engine's oriented size (30×40). An uncontrolled input keeps the value it mounted with, so an untouched submit is
 * only correct if the forms remount when the answer changes; the key is what makes React do that.
 */
test('an untouched crop or resize form takes the oriented size once the delayed inspection lands', () => {
  const stored = { width: 40, height: 30 };
  const oriented = { width: 30, height: 40 };
  const mounted = forms(editSize(stored));
  const answered = forms(editSize(stored, oriented));
  assert.deepEqual(fields(byTitle(mounted, copy.crop).props.children), { x: 0, y: 0, width: 40, height: 30 });
  assert.deepEqual(fields(byTitle(answered, copy.crop).props.children), { x: 0, y: 0, width: 30, height: 40 });
  assert.deepEqual(fields(byTitle(answered, copy.resize).props.children), { width: 30, height: 40 });
  assert.notEqual(byTitle(mounted, copy.crop).key, byTitle(answered, copy.crop).key, 'Crop remounts, so its untouched inputs take the oriented defaults.');
  assert.notEqual(byTitle(mounted, copy.resize).key, byTitle(answered, copy.resize).key, 'Resize remounts too.');
  assert.equal(byTitle(mounted, copy.export).key, byTitle(answered, copy.export).key, 'Export keeps what was typed.');
  const image = { assetId: randomUUID(), name: 'Beach.png', path: '/library/blob', mime: 'image/png', width: 30, height: 40 };
  const target = { id: randomUUID(), assetId: image.assetId };
  assert.doesNotThrow(() => cropPlan(cropInput.parse({ ...target, ...cropValues(answered) }), image), 'The untouched oriented submit plans.');
  assert.throws(() => cropPlan(cropInput.parse({ ...target, ...cropValues(mounted) }), image), (error: unknown) => error instanceof Refusal, 'The stale untouched submit is refused.');
});
