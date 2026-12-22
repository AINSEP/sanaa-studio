import { useState, type ReactNode } from 'react';
import { canvasLayerColors } from '@sanaa/canvas/engine';
import { RemixIcon } from '@jini-ai/ui';
import type { CanvasInspectorContext, Layer } from '@sanaa/contracts';
import { Fields, SelectEntity } from '../shared/controls.js';
import { EmptyState, IndexIntro, PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import type { Session } from '../shared/hooks.js';
import { useCanvas } from './canvas-model.js';
import { CanvasStage, type SurfaceOptions } from './canvas-surface.js';
import { useCanvasTypography } from './canvas-fonts.js';
import { Button } from '@jini-ai/ui-kit/react';
import { ArrangeForm, EditButtons, RelinkForm, SaveBadge, ShortcutList } from './canvas-basics-controls.js';
import { LayerList } from './canvas-layer-list.js';
import { handleCanvasShortcut } from './canvas-shortcuts.js';
import { useInspectorContext } from './canvas-slots.js';
import { CanvasCommands, Modes, VectorCommands } from './canvas-controls.js';
import { ReadError } from '../shared/read-error.js';

/** `inspectorSlots` renders module panels below the built-in inspector; the app supplies it so this page never imports module code. */
export function CanvasPage({ session, slug, openCanvas, engines, inspectorSlots, useCanvasHook = useCanvas, useTypographyHook = useCanvasTypography,
  useInspectorContextHook = useInspectorContext }: {
  session: Session; slug?: string; openCanvas?(slug: string): void; engines: SurfaceOptions; inspectorSlots?(context: CanvasInspectorContext): ReactNode;
  useCanvasHook?: typeof useCanvas; useTypographyHook?: typeof useCanvasTypography; useInspectorContextHook?: typeof useInspectorContext;
}) {
  const model = useCanvasHook(session, { slug, openCanvas });
  const { doc, board } = model;
  const typography = useTypographyHook(session, board);
  const inspector = useInspectorContextHook({ t: model.t, documentId: doc?.id, selection: model.interaction.selection, layer: model.layer,
    images: model.images, links: model.links }, session);
  return <WorkspaceFrame><section className="page canvas-page" onKeyDownCapture={event => handleCanvasShortcut(model, event)}>
    <PageHeader eyebrow="Design" title="Canvas" subtitle="Compose artboards with shapes, text and images." actions={<SaveBadge model={model}/>}/>
    <ReadError reads={[...model.failures, ...typography.failures]}/>
    <CanvasToolbar model={model}/>
    {board && doc ? <div className="canvas-layout">
      <CanvasWorkspace model={model} engines={engines} typography={typography}/>
      <section className="panel canvas-inspector" aria-label={model.t('Layers and properties')}>
        <LayerList model={model} board={board}/>
        <CanvasInspector model={model} typography={typography}/>
        {inspectorSlots?.(inspector)}
      </section>
    </div> : <EmptyState icon="layout-masonry-line" title="Start with a blank artboard" detail="Create a canvas to start adding layers."/>}
  </section></WorkspaceFrame>;
}

function CanvasToolbar({ model }: { model: CanvasModel }) {
  const { t, documents, doc, boards, board } = model;
  return <section className="panel canvas-document-tools">
    <IndexIntro title="Documents" detail="Open a canvas, then choose the artboard you want to work on."/>
    <div className="toolbar">
      {documents.length > 0 && <label>{t('Canvas document')}<select value={doc?.id ?? ''} onChange={event => model.selectDocument(event.currentTarget.value)}>
        {!doc && <option value="">{t('Choose…')}</option>}
        {documents.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}
      {board && <label>{t('Artboard')}<select value={board.id} onChange={event => model.selectBoard(event.currentTarget.value)}>
        {boards.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}
      {board && <span className="index-count">{board.width} × {board.height}</span>}
      {board && <details className="canvas-resize"><summary className="icon-text"><RemixIcon name="aspect-ratio-line" size={15}/>{t('Resize copy')}</summary>
        <div className="canvas-commands">
          {resizePresets.map(item => <Button key={item.preset} variant="ghost" agentHandle={'canvas-resize-' + item.preset}
            onPress={() => model.resizeCopy(item.preset)}>{t(item.label)}</Button>)}
        </div>
      </details>}
      <NewCanvas model={model}/>
      {board && <Button className="button-primary" agentHandle="canvas-export-png" onPress={model.exportPng}>{t('Export PNG to Library')}</Button>}
      {board && <Button agentHandle="canvas-export-svg" onPress={model.exportSvg}>{t('Export SVG to Library')}</Button>}
    </div>
  </section>;
}

/** Keyed by the open canvas, so creating one (which opens it) closes the form. */
export function NewCanvas({ model }: { model: CanvasModel }) {
  return <details key={model.doc?.id} className="canvas-new">
    <summary className="icon-text"><RemixIcon name="add-line" size={15}/>{model.t('New canvas')}</summary><CreateForm model={model}/>
  </details>;
}

const resizePresets = [
  { preset: 'instagram-square', label: 'Instagram square' },
  { preset: 'instagram-portrait', label: 'Instagram portrait' },
  { preset: 'story', label: 'Story' },
  { preset: 'youtube', label: 'YouTube' },
] as const;

function CreateForm({ model }: { model: CanvasModel }) {
  const { t } = model;
  return <Fields button="Create canvas" primary onSubmit={model.create}><label>{t('Canvas name')}
    <input name="name" required maxLength={160}/></label><Modes t={model.t}/></Fields>;
}

function CanvasWorkspace({ model, engines, typography }: { model: CanvasModel; engines: SurfaceOptions; typography: Typography }) {
  const { doc, board, interaction, api, t } = model;
  const [penTarget, setPenTarget] = useState<string>();
  if (!doc || !board || !model.registry) return null;
  const mode = doc.mode ?? 'design';
  const key = doc.engine ?? model.registry.defaults[mode];
  const Editor = engines[key];
  const target = doc.id + board.id + key;
  const pen = key === 'konva' && penTarget === target;
  return <div className="panel canvas-space">
    <div className="canvas-stage-tools">
      <CanvasCommands model={model} mode={mode} engine={key} pen={pen} togglePen={() => setPenTarget(pen ? undefined : target)}/>
      <div className="canvas-tool-row canvas-tool-row-edit"><EditButtons model={model}/><ShortcutList model={model}/></div>
    </div>
    {Editor ? <CanvasStage key={target} Editor={Editor} loading={t('Loading canvas editor…')}
      dropSvg={model.dropSvg} label={t('Artboard viewport')} svgError={t('Pick an SVG file under 96 KB.')}
      surface={{ document: doc, artboardId: board.id, interaction, pen, outlines: typography.outlines,
        missingMedia: new Set(model.links.filter(link => link.state === 'missing').map(link => link.layerId)),
        missingMediaLabel: t('Missing media'), textEditorLabel: t('Edit layer text'), assetUrl: api.assetUrl, assetData: api.assetData, onIntent: model.gesture }}/>
      : <p role="status">{t('This canvas engine is unavailable.')}</p>}
  </div>;
}

type Typography = ReturnType<typeof useCanvasTypography>;
type CanvasModel = ReturnType<typeof useCanvas>;
function CanvasInspector({ model, typography }: { model: CanvasModel; typography: Typography }) {
  const { t, layer } = model;
  return <>
    <details className="inspector-section"><summary>{t('New layer')}</summary><LayerForm model={model} fonts={typography.fonts}/></details>
    <div className="inspector-section">
      <h2>{t('Properties')}</h2>
      {layer ? <p className="inspector-hint">{layer.name}</p> : <p className="inspector-hint">{t('Select a layer to inspect it.')}</p>}
      <RelinkForm model={model}/>
      <ArrangeForm model={model}/>
      <LayerTypography model={model} typography={typography}/>
      {layer && <details><summary>{t('Transform')}</summary><TransformForm key={layer.id + model.doc?.revision} model={model} layer={layer}/></details>}
    </div>
    <details className="inspector-section"><summary>{t('Vector')}</summary><VectorCommands model={model}/></details>
    <details className="inspector-section"><summary>{t('Artboards')}</summary><ArtboardForm model={model}/></details>
  </>;
}

function ArtboardForm({ model }: { model: CanvasModel }) {
  const { t } = model;
  return <Fields button="Add artboard" onSubmit={model.addBoard}>
    <label>{t('Artboard name')}<input name="name" required maxLength={160}/></label>
    <SelectEntity name="pageId" label="Existing page (or create a page)" values={model.doc?.pages ?? []} optional/>
    <label>{t('New page name')}<input name="pageName" maxLength={160}/></label>
    <label>{t('Width')}<input name="width" type="number" defaultValue={1280} min={16} max={4096} required/></label>
    <label>{t('Height')}<input name="height" type="number" defaultValue={720} min={16} max={4096} required/></label>
  </Fields>;
}

function LayerForm({ model, fonts }: { model: CanvasModel; fonts: Typography['fonts'] }) {
  const { t, board, images } = model;
  const [kind, setKind] = useState<'shape' | 'text' | 'image' | 'group'>('shape');
  return <Fields button="Add layer" onSubmit={model.addLayer}>
    <label>{t('Name')}<input name="name" required maxLength={160}/></label>
    <label>{t('Layer type')}<select name="kind" value={kind} onChange={event => setKind(event.target.value as typeof kind)}><option value="shape">{t('Shape')}</option><option value="text">{t('Text')}</option>
      <option value="image">{t('Image')}</option><option value="group">{t('Group')}</option></select></label>
    {kind === 'shape' && <label>{t('Shape')}<select name="shape"><option value="rectangle">{t('Rectangle')}</option><option value="ellipse">{t('Ellipse')}</option></select></label>}
    {kind === 'text' && <><label>{t('Text')}<input name="text" maxLength={1000}/></label><FontField t={t} fonts={fonts}/></>}
    {(kind === 'shape' || kind === 'text') && <label>{t('Fill')}<input key={kind} name="color" type="color" defaultValue={canvasLayerColors[kind]}/></label>}
    {kind === 'image' && <SelectEntity name="assetId" label="Library image" values={images}/>}
    <SelectEntity name="parentId" label="Parent group" values={board?.layers.filter(layer => layer.content.kind === 'group') ?? []} optional/>
  </Fields>;
}
function TransformForm({ model, layer }: { model: CanvasModel; layer: Layer }) {
  const { t } = model;
  return <>
    <Fields title="Transform" button="Apply transform" onSubmit={model.move}>
      <label>{t('X (0–1)')}<input name="x" type="number" min="0" max="1" step="any" defaultValue={layer.bounds.x} required/></label>
      <label>{t('Y (0–1)')}<input name="y" type="number" min="0" max="1" step="any" defaultValue={layer.bounds.y} required/></label>
      <label>{t('Anchor')}<select name="anchor">{['top-left', 'top-right', 'centre', 'bottom-left', 'bottom-right'].map(name => <option key={name} value={name}>{t(name)}</option>)}</select></label>
      <label>{t('Rotation')}<input name="rotation" type="number" min="-360" max="360" step="any" defaultValue={layer.rotation}/></label>
    </Fields>
    <Fields button="Change z-order" onSubmit={model.order}>
      <label>{t('Position in stack (zero starts at the back)')}<input name="order" type="number" min="0" max={(model.board?.layers.length ?? 1) - 1}
        defaultValue={model.board?.layers.indexOf(layer)} required/></label>
    </Fields>
  </>;
}

function LayerTypography({ model, typography }: { model: CanvasModel; typography: Typography }) {
  const { layer, doc, interaction } = model;
  const { brand, fonts } = typography;
  return <>
    {layer?.content.kind === 'text' && <FontForm key={layer.id + ':' + doc?.revision} model={model} fonts={fonts} current={layer.content.fontId}/>}
    {brand && interaction.selection.length > 0 && <BrandForm key={brand.id + ':' + brand.revision} model={model} kit={brand} fonts={fonts}/>}
  </>;
}

function FontField({ t, fonts, current }: { t: CanvasModel['t']; fonts: Typography['fonts']; current?: string }) {
  return <label>{t('Text font')}<select name="fontId" defaultValue={current ?? ''} data-agent-element="canvas-text-font">
    <option value="">{t('Default font')}</option>
    {current && !fonts.some(font => font.id === current) && <option value={current}>{t('Font not listed')}</option>}
    {fonts.map(font => <option value={font.id} key={font.id}>{font.name}</option>)}
  </select></label>;
}

function FontForm({ model, fonts, current }: { model: CanvasModel; fonts: Typography['fonts']; current?: string }) {
  return <Fields button="Set text font" onSubmit={model.setFont}><FontField t={model.t} fonts={fonts} current={current}/></Fields>;
}

function BrandForm({ model, kit, fonts }: { model: CanvasModel; kit: NonNullable<Typography['brand']>; fonts: Typography['fonts'] }) {
  const { t } = model;
  return <Fields button="Apply active brand to selection" onSubmit={model.applyBrand}>
    <strong>{kit.name}</strong><input type="hidden" name="brandId" value={kit.id}/>
    <label>{t('Brand color')}<select name="colorName" defaultValue={kit.palette[0]?.name ?? ''} data-agent-element="canvas-brand-color">
      <option value="">{t('Leave unchanged')}</option>
      {kit.palette.map(item => <option value={item.name} key={item.name}>{item.name} ({item.color})</option>)}
    </select></label>
    <label>{t('Brand font')}<select name="fontId" defaultValue={kit.fonts[0] ?? ''} data-agent-element="canvas-brand-font">
      <option value="">{t('Leave unchanged')}</option>
      {kit.fonts.map(id => <option value={id} key={id}>{fonts.find(font => font.id === id)?.name ?? id}</option>)}
    </select></label>
  </Fields>;
}
