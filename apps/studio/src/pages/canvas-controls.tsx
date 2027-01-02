import { Button } from '@jini-ai/ui-kit/react';
import { svgImportMessage, type CanvasMode } from '@sanaa/contracts';
import type { useCanvas } from './canvas-model.js';
import { Fields } from '../shared/controls.js';

type Model = ReturnType<typeof useCanvas>;
const labels = { design: 'Design', photo: 'Photo', sketch: 'Sketch' } as const;

export function Modes({ t, mode, set }: { t: Model['t']; mode?: CanvasMode; set?: Model['mode'] }) {
  return <label>{t('Canvas mode')}{set
    ? <select value={mode} onChange={event => set(event.target.value as CanvasMode)}><ModeOptions t={t}/></select>
    : <select name="mode" defaultValue="design"><ModeOptions t={t}/></select>}
  </label>;
}

function ModeOptions({ t }: { t: Model['t'] }) {
  return <>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</>;
}

export function CanvasCommands({ model, mode, engine, pen, togglePen }: { model: Model; mode: CanvasMode; engine: string; pen?: boolean; togglePen?(): void }) {
  const { t, interaction: { viewport } } = model;
  const options = model.registry?.options.filter(item => item.modes.includes(mode)) ?? [];
  const zoomIn = () => model.camera({ ...viewport, zoom: Math.min(80, viewport.zoom * 1.25) });
  const zoomOut = () => model.camera({ ...viewport, zoom: Math.max(0.01, viewport.zoom / 1.25) });
  return <div className="canvas-commands">
    <Modes t={t} mode={mode} set={model.mode}/>
    <label>{t('Canvas engine')}<select value={engine} onChange={event => model.engine(event.target.value)}>
      {options.map(option => <option key={option.id} value={option.id}>{t(option.label)}</option>)}
    </select></label>
    <Button variant="secondary" agentHandle="canvas-zoom-out" attrs={{ 'aria-label': t('Zoom out') }} onPress={zoomOut}>−</Button>
    <Button variant="secondary" agentHandle="canvas-fit-artboard" onPress={() => model.camera({ x: 0, y: 0, zoom: 1 })}>{t('Fit artboard')}</Button>
    <Button variant="secondary" agentHandle="canvas-zoom-in" attrs={{ 'aria-label': t('Zoom in') }} onPress={zoomIn}>+</Button>
    {engine === 'konva' && <button type="button" aria-pressed={pen ?? false} onClick={togglePen}
      title={t('Click or drag to add points. Alt-drag for independent handles. Click the first point to close, or press Enter or Escape to finish.')}>{t('Pen')}</button>}
    {options.find(option => option.id === engine)?.ink && <SketchTools model={model}/>}
  </div>;
}

function SketchTools({ model }: { model: Model }) {
  const { t, interaction: { sketchTool } } = model;
  return <>
    <button type="button" aria-pressed={sketchTool === 'select'} onClick={() => model.sketchTool('select')}>{t('Select ink')}</button>
    <button type="button" aria-pressed={sketchTool === 'draw'} onClick={() => model.sketchTool('draw')}>{t('Draw ink')}</button>
    <button type="button" aria-pressed={sketchTool === 'pan'} onClick={() => model.sketchTool('pan')}>{t('Pan')}</button>
    <button type="button" aria-pressed={sketchTool === 'erase'} onClick={() => model.sketchTool('erase')}>{t('Erase ink')}</button>
  </>;
}

export function VectorCommands({ model }: { model: Model }) {
  const { t, interaction, board } = model;
  const operands = interaction.selection.map(id => board?.layers.find(layer => layer.id === id));
  const eligible = operands.length === 2 && operands.every(layer => layer && !layer.parentId
    && (layer.content.kind === 'shape' || (layer.content.kind === 'path' && layer.content.fill)));
  return <>
    <Fields title="Vector" button="Import SVG" onSubmit={model.importSvg}>
      <label>{t('Simple SVG file')}<input name="svg" type="file" accept=".svg,image/svg+xml" required/></label>
      <input name="svgError" type="hidden" value={t(svgImportMessage)}/>
    </Fields>
    {eligible && <div className="canvas-commands">
      <Button variant="secondary" agentHandle="canvas-union" onPress={model.union}>{t('Union')}</Button>
      <Button variant="secondary" agentHandle="canvas-subtract" onPress={model.subtract}>{t('Subtract second from first')}</Button>
      <Button variant="secondary" agentHandle="canvas-intersect" onPress={model.intersect}>{t('Intersect')}</Button>
    </div>}
  </>;
}
