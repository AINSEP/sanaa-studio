import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { canvasLayerColors } from '@sanaa/canvas/engine';
import { RemixIcon } from '@jini-ai/ui';
import type { CanvasInspectorContext, Layer } from '@sanaa/contracts';
import { artboardSide, svgImportMessage } from '@sanaa/contracts';
import { Fields, SelectEntity } from '../shared/controls.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import type { Session } from '../shared/hooks.js';
import { useCanvas } from './canvas-model.js';
import { CanvasStage, type SurfaceOptions } from './canvas-surface.js';
import { useCanvasTypography } from './canvas-fonts.js';
import { Button } from '@jini-ai/ui-kit/react';
import { ArrangeForm, EditButtons, editState, RelinkForm, SaveBadge, ShortcutList } from './canvas-basics-controls.js';
import { LayerList } from './canvas-layer-list.js';
import { handleCanvasShortcut } from './canvas-shortcuts.js';
import { useInspectorContext } from './canvas-slots.js';
import { CanvasCommands, Modes, VectorCommands } from './canvas-controls.js';
import { ReadError } from '../shared/read-error.js';
import { HeadingMore, type HeadingMoreItem } from '../shell/HeadingMore.js';
import type { MenuItem } from '../shell/menus.js';
import { PageControls, usePageMenu } from '../shell/page-slots.js';

// Only where there is a page to style: the tests load this module in Node, which cannot import a stylesheet.
if (typeof document !== 'undefined') void import('./canvas-page.css');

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
  const creator = useRef<HTMLDialogElement>(null);
  const menus = canvasMenus(model, () => creator.current?.showModal());
  usePageMenu(menus);
  return <WorkspaceFrame><section className="page canvas-page" onKeyDownCapture={event => handleCanvasShortcut(model, event)}>
    <PageHeader title="Canvas" subtitle="Compose artboards with shapes, text and images."
      actions={<CanvasActions model={model} more={headingItems(menus.file)}/>}/>
    <NewCanvasDialog model={model} dialog={creator}/>
    <ReadError reads={[...model.failures, ...typography.failures]}/>
    {board && doc ? <>
      <CanvasWorkspace model={model} engines={engines} typography={typography}/>
      <PageControls label="Layers and properties">
        <div className="canvas-inspector">
          <LayerList model={model} board={board}/>
          <CanvasInspector model={model} typography={typography}/>
          {inspectorSlots?.(inspector)}
        </div>
      </PageControls>
    </> : <EmptyState icon="layout-masonry-line" title="Start with a blank artboard" detail="Create a canvas to start adding layers."/>}
  </section></WorkspaceFrame>;
}

/** File and Edit entries: the heading's and the tool row's own actions, off where those cannot run. */
export function canvasMenus(model: CanvasModel, newCanvas: () => void): { file: MenuItem[]; edit: MenuItem[] } {
  const { t, board } = model;
  const off = editState(model);
  const resize = resizePresets.map(({ preset, label }) => ({
    id: 'canvas.resize.' + preset, label: t('Resize copy: {preset}', { preset: t(label) }), run: () => model.resizeCopy(preset), disabled: !board,
  }));
  return {
    file: [
      { id: 'canvas.new', label: t('New canvas…'), run: newCanvas },
      { id: 'canvas.export-png', label: t('Export PNG to Library'), run: model.exportPng, disabled: !board },
      { id: 'canvas.export-svg', label: t('Export SVG to Library'), run: model.exportSvg, disabled: !board },
      ...resize,
    ],
    edit: [
      { id: 'canvas.undo', label: t('Undo'), run: model.undo, disabled: off.undo },
      { id: 'canvas.redo', label: t('Redo'), run: model.redo, disabled: off.redo },
      { id: 'canvas.copy', label: t('Copy'), run: model.copy, disabled: off.copy },
      { id: 'canvas.paste', label: t('Paste'), run: model.paste, disabled: off.paste },
      { id: 'canvas.duplicate', label: t('Duplicate'), run: model.duplicate, disabled: off.duplicate },
      { id: 'canvas.delete', label: t('Delete'), run: model.remove, disabled: off.remove },
    ],
  };
}

/** The File entries in the order their heading controls give way when the row is too narrow. */
export function headingItems(file: readonly MenuItem[]): HeadingMoreItem[] {
  const of = (id: string) => file.filter(item => item.id === id);
  return [
    ...file.filter(item => item.id.startsWith('canvas.resize.')).map(item => ({ ...item, counterpart: 'canvas.resize' })),
    ...of('canvas.export-svg'), ...of('canvas.new'), ...of('canvas.export-png'),
  ];
}

function CanvasActions({ model, more }: { model: CanvasModel; more: HeadingMoreItem[] }) {
  const { board } = model;
  return <>
    <DocumentPickers model={model}/>
    {board && <span data-heading-item="canvas.resize"><ResizeCopy model={model}/></span>}
    <span data-heading-item="canvas.new"><NewCanvas model={model}/></span>
    {board && <span data-heading-item="canvas.export-png">
      <Button className="button-primary" agentHandle="canvas-export-png" onPress={model.exportPng}>{model.t('Export PNG to Library')}</Button></span>}
    {board && <span data-heading-item="canvas.export-svg">
      <Button agentHandle="canvas-export-svg" onPress={model.exportSvg}>{model.t('Export SVG to Library')}</Button></span>}
    <HeadingMore items={more}/>
    <SaveBadge model={model}/>
  </>;
}

function DocumentPickers({ model }: { model: CanvasModel }) {
  const { t, documents, doc, boards, board } = model;
  return <>
    {documents.length > 0 && <select aria-label={t('Canvas document')} value={doc?.id ?? ''}
      onFocus={model.refreshDocuments} onChange={event => model.selectDocument(event.currentTarget.value)}>
      {!doc && <option value="">{t('Choose…')}</option>}
      {documents.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>}
    {board && <select aria-label={t('Artboard')} value={board.id} onChange={event => model.selectBoard(event.currentTarget.value)}>
      {boards.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>}
    {board && <span className="index-count canvas-size">{board.width} × {board.height}</span>}
  </>;
}

function ResizeCopy({ model }: { model: CanvasModel }) {
  const { t } = model;
  return <details className="workspace-disclosure canvas-resize">
    <summary className="icon-text"><RemixIcon name="aspect-ratio-line" size={15}/>{t('Resize copy')}</summary>
    <div className="workspace-popover canvas-commands">
      {resizePresets.map(item => <Button key={item.preset} variant="ghost" agentHandle={'canvas-resize-' + item.preset}
        onPress={() => model.resizeCopy(item.preset)}>{t(item.label)}</Button>)}
    </div>
  </details>;
}

/** The menus' way to the New canvas form, which works when the heading has no room for its button. */
function NewCanvasDialog({ model, dialog }: { model: CanvasModel; dialog: RefObject<HTMLDialogElement | null> }) {
  const { t } = model;
  const close = () => dialog.current?.close();
  return <dialog key={model.doc?.id} ref={dialog} className="studio-confirm canvas-new-dialog" aria-label={t('New canvas')}>
    <CreateForm model={model}/>
    <button type="button" onClick={close}>{t('Cancel')}</button>
  </dialog>;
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
  const Editor = Object.hasOwn(engines, key) ? engines[key as keyof SurfaceOptions] : undefined;
  const target = doc.id + board.id + key;
  const pen = key === 'konva' && penTarget === target;
  return <div className="canvas-space">
    <div className="canvas-stage-tools">
      <CanvasCommands model={model} mode={mode} engine={key} pen={pen} togglePen={() => setPenTarget(pen ? undefined : target)}/>
      <div className="canvas-tool-row canvas-tool-row-edit"><EditButtons model={model}/><ShortcutList model={model}/></div>
    </div>
    {Editor ? <CanvasStage key={target} Editor={Editor} loading={t('Loading canvas editor…')}
      dropSvg={model.dropSvg} label={t('Artboard viewport')} svgError={t(svgImportMessage)}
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
    <label>{t('Width')}<input name="width" type="number" defaultValue={1280} min={16} max={artboardSide} required/></label>
    <label>{t('Height')}<input name="height" type="number" defaultValue={720} min={16} max={artboardSide} required/></label>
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
      <label>{t('X (0–1)')}<input name="x" type="number" step="any" defaultValue={layer.bounds.x} required/></label>
      <label>{t('Y (0–1)')}<input name="y" type="number" step="any" defaultValue={layer.bounds.y} required/></label>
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
