import { useState } from 'react';
import type { CanvasInspectorPanelProps } from '@sanaa/contracts';

const counted = (value: unknown) => typeof value === 'object' && value !== null && 'count' in value && typeof value.count === 'number' ? value.count : undefined;

/** The fixture's canvas inspector panel: it reads the selection and runs its read-only tool through the host. */
export function FixturePanel({ context }: CanvasInspectorPanelProps) {
  const { t } = context;
  const [count, setCount] = useState<number>();
  const inspect = () => { void context.invoke('fixture.inspect', { selectionIds: context.selectionIds }).then(value => setCount(counted(value))); };
  return <div className="fixture-panel">
    <p className="inspector-hint">{context.selectedImage ? t('An image layer is selected.') : t('Select an image layer to inspect it.')}</p>
    <button type="button" className="button" onClick={inspect}>{t('Count selected layers')}</button>
    {count !== undefined && <p role="status">{t('Selected layers')}: {count}</p>}
  </div>;
}
