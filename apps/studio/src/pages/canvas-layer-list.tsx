import { IconButton } from '@jini-ai/ui-kit/react';
import type { Artboard, Layer } from '@sanaa/contracts';
import { effectiveFlags } from '@sanaa/canvas/engine';
import type { DragEvent } from 'react';
import type { useCanvas } from './canvas-model.js';

type Model = ReturnType<typeof useCanvas>;
const type = 'application/x-sanaa-layer';

export function LayerList({ model, board }: { model: Model; board: Artboard }) {
  const { t } = model;
  return <section className="layer-section" aria-label={t('Layers')}>
    <div className="inspector-heading"><h2>{t('Layers')}</h2><span>{board.layers.length}</span></div>
    {board.layers.length === 0 && <p className="inspector-hint">{t('Add a layer to start composing.')}</p>}
    <ul className="layer-stack">{[...board.layers].reverse().map(item => <LayerRow key={item.id} model={model} board={board} item={item}/>)}</ul>
  </section>;
}

function LayerRow({ model, board, item }: { model: Model; board: Artboard; item: Layer }) {
  const { t } = model;
  const flags = effectiveFlags(board, item);
  const missing = model.links.some(link => link.layerId === item.id && link.state === 'missing');
  const selected = model.interaction.selection.includes(item.id);
  const order = (event: DragEvent<HTMLLIElement>) => reorder(event, { model, board, item });
  return <li className="layer-row" data-selected={selected} data-hidden={flags.hidden} data-layer-id={item.id} draggable={!flags.locked}
    onDragStart={event => startDrag(event, item.id)} onDragOver={allowDrop} onDrop={order}>
    <button type="button" className="layer-name" data-agent-element={'layer-' + item.id} aria-pressed={selected}
      onClick={event => model.selectLayer(item.id, event.shiftKey || event.metaKey || event.ctrlKey)}>
      <span className="layer-grip" aria-hidden="true">{item.parentId ? '↳' : '⠿'}</span>
      <span>{item.name}{missing && <small className="missing-label">{t('Missing media')}</small>}</span>
    </button>
    <IconButton label={item.hidden ? t('Show layer') : t('Hide layer')} agentHandle={'layer-visibility-' + item.id}
      variant="ghost" onPress={() => model.flags(item, { hidden: !item.hidden })}><StateIcon visible={!flags.hidden}/></IconButton>
    <IconButton label={item.locked ? t('Unlock layer') : t('Lock layer')} agentHandle={'layer-lock-' + item.id}
      variant="ghost" onPress={() => model.flags(item, { locked: !item.locked })}><StateIcon locked={flags.locked}/></IconButton>
  </li>;
}

function startDrag(event: DragEvent, id: string) {
  event.dataTransfer.setData(type, id);
  event.dataTransfer.effectAllowed = 'move';
}

function allowDrop(event: DragEvent) {
  if (event.dataTransfer.types.includes(type)) event.preventDefault();
}

function reorder(event: DragEvent, { model, board, item }: { model: Model; board: Artboard; item: Layer }) {
  const id = event.dataTransfer.getData(type);
  const source = board.layers.find(layer => layer.id === id);
  if (!source || source === item || source.parentId !== item.parentId) return;
  event.preventDefault();
  void model.dropLayer(id, board.layers.indexOf(item));
}

function StateIcon(state: { visible: boolean } | { locked: boolean }) {
  const path = 'visible' in state ? visibilityPath(state.visible) : lockPath(state.locked);
  return <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <path d={path} strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

function visibilityPath(visible: boolean) {
  const eye = 'M2 10c2.5-4 5-5 8-5s5.5 1 8 5c-2.5 4-5 5-8 5s-5.5-1-8-5Z';
  return eye + (visible ? 'M12 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z' : 'M3 17 17 3');
}

function lockPath(locked: boolean) {
  return 'M5 9h10v8H5Z M10 12v2' + (locked ? 'M7 9V6a3 3 0 1 1 6 0v3' : 'M7 9V6a3 3 0 0 1 5.8-1');
}
