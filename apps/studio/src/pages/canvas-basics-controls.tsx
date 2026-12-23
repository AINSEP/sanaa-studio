import { Badge, Button } from '@jini-ai/ui-kit/react';
import { Fields, SelectEntity } from '../shared/controls.js';
import type { useCanvas } from './canvas-model.js';

type Model = ReturnType<typeof useCanvas>;
const saveLabels = { saving: 'Saving…', saved: 'Saved', failed: 'Edit not saved' } as const;
const arrange = {
  left: 'Align left', center: 'Align horizontal centers', right: 'Align right',
  top: 'Align top', middle: 'Align vertical centers', bottom: 'Align bottom',
  'distribute-horizontal': 'Distribute horizontal spacing', 'distribute-vertical': 'Distribute vertical spacing',
} as const;

export function SaveBadge({ model }: { model: Model }) {
  const { t, status, doc } = model;
  if (!doc) return null;
  return <div className="canvas-save" role="status" data-save-state={status} data-revision={doc.revision}>
    <Badge tone={status === 'failed' ? 'danger' : status === 'saved' ? 'success' : 'info'}>{t(saveLabels[status])}</Badge>
    <small>{t('Revision')} {doc.revision}</small>
  </div>;
}

/** Which edits have nothing to act on; the tool row and the Edit menu agree through this. */
export function editState({ history, clipboard, interaction }: Pick<Model, 'history' | 'clipboard' | 'interaction'>) {
  const none = interaction.selection.length === 0;
  return { undo: !history?.undo.length, redo: !history?.redo.length, copy: none, paste: !clipboard?.count, duplicate: none, remove: none };
}

export function EditButtons({ model }: { model: Model }) {
  const { t } = model;
  const off = editState(model);
  return <div className="canvas-edit-buttons" role="group" aria-label={t('Edit controls')}>
    <Button agentHandle="canvas-undo" onPress={model.undo} disabled={off.undo}>{t('Undo canvas edit')}</Button>
    <Button agentHandle="canvas-redo" onPress={model.redo} disabled={off.redo}>{t('Redo canvas edit')}</Button>
    <Button agentHandle="canvas-copy" variant="ghost" onPress={model.copy} disabled={off.copy}>{t('Copy')}</Button>
    <Button agentHandle="canvas-paste" variant="ghost" onPress={model.paste} disabled={off.paste}>{t('Paste')}</Button>
    <Button agentHandle="canvas-duplicate" variant="ghost" onPress={model.duplicate} disabled={off.duplicate}>{t('Duplicate')}</Button>
    <Button agentHandle="canvas-delete" variant="ghost" onPress={model.remove} disabled={off.remove}>{t('Delete')}</Button>
  </div>;
}

export function ArrangeForm({ model }: { model: Model }) {
  const { t, interaction } = model;
  if (interaction.selection.length < 2) return null;
  return <Fields button="Apply arrangement" onSubmit={model.arrange}>
    <label>{t('Arrangement')}<select name="arrange">
      {Object.entries(arrange).map(([value, label]) => <option value={value} key={value}
        disabled={value.startsWith('distribute') && interaction.selection.length < 3}>{t(label)}</option>)}
    </select></label>
  </Fields>;
}

export function RelinkForm({ model }: { model: Model }) {
  const { layer, t } = model;
  if (layer?.content.kind !== 'image') return null;
  const missing = model.links.some(link => link.layerId === layer.id && link.state === 'missing');
  return <Fields title="Image link" button="Relink image" onSubmit={data => model.relink(layer, data)}>
    {missing && <p className="missing-label">{t('Missing media')}</p>}
    <SelectEntity name="assetId" label="Replacement library image" values={model.images}/>
  </Fields>;
}

export function ShortcutList({ model }: { model: Model }) {
  const { t, shortcuts } = model;
  const names = {
    delete: 'Delete', left: 'Nudge left', right: 'Nudge right', up: 'Nudge up', down: 'Nudge down',
    clear: 'Clear selection', selectAll: 'Select all', copy: 'Copy', paste: 'Paste', duplicate: 'Duplicate',
    undo: 'Undo canvas edit', redo: 'Redo canvas edit',
  } as const;
  return <details className="canvas-shortcuts"><summary>{t('Keyboard shortcuts')}</summary>
    <dl>{shortcuts?.map(binding => <div key={binding.key + String(binding.shift)}>
      <dt>{t(names[binding.action])}</dt><dd><kbd>{binding.mod ? 'Cmd/Ctrl + ' : ''}{binding.shift ? 'Shift + ' : ''}{binding.key}</kbd></dd>
    </div>)}</dl>
    <p>{t('Hold Shift with an arrow key to nudge 10 pixels.')}</p>
  </details>;
}
