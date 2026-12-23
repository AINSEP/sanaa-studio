import { rasterMime } from '@sanaa/contracts';
import { useState } from 'react';
import { asset, canvasMode, document, type Artboard, type CanvasDocument as Doc, type CanvasResizePreset, type Layer } from '@sanaa/contracts';
import { fitImageBounds, newLayerBounds } from '@sanaa/canvas/engine';
import { useT } from '@jini-ai/ui';
import { z } from 'zod';
import { field, listResponse } from '../shared/controls.js';
import { usePageContext, type Session, useReadState } from '../shared/hooks.js';
import { canvasBasics } from './canvas-basics-model.js';
import { useCanvasPoll, useEditorReads } from './canvas-reads.js';
import { useCanvasSave, type SaveCanvas } from './canvas-save.js';
import { canvasEdits, useInteraction, type Target } from './canvas-edit-model.js';

const docs = z.array(document);
const assets = listResponse(asset);
const engines = z.object({ defaults: z.record(canvasMode, z.string()), options: z.array(z.object({
  id: z.string(), label: z.string(), modes: z.array(canvasMode), ink: z.boolean().optional(),
})) });
const content = {
  shape: (data: FormData) => ({ kind: 'shape', shape: field(data, 'shape') === 'ellipse' ? 'ellipse' : 'rectangle', color: field(data, 'color') }),
  text: (data: FormData) => ({ kind: 'text', text: field(data, 'text'), color: field(data, 'color'), fontId: field(data, 'fontId') || undefined }),
  image: (data: FormData) => ({ kind: 'image', assetId: field(data, 'assetId') }),
  group: () => ({ kind: 'group' }),
} satisfies Record<string, (data: FormData) => Layer['content']>;

type CanvasOptions = { slug?: string; openCanvas?(slug: string): void; useTHook?: typeof useT; useInteractionHook?: typeof useInteraction };

export function useCanvas(session: Session, options: CanvasOptions = {}) {
  const { api, invoke } = session;
  const stamp = session.stamp + useCanvasPoll();
  const canvasSession = { ...session, stamp };
  const { useTHook = useT, useInteractionHook = useInteraction } = options;
  const t = useTHook();
  const [documentId, selectDocument] = useState<string>();
  const [boardId, selectBoard] = useState<string>();
  const { latest, queue, status } = useCanvasSave(session.refresh);
  const listedRead = useReadState({ api, stamp, id: 'canvas.document.list', args: '{}', schema: docs }), listed = listedRead.value ?? [];
  const documents = latest ? merged(listed, latest) : listed;
  const { doc, board, boards } = selection({ documents, documentId, boardId, slug: options.slug });
  const change = coordinates(doc, board);
  const save: SaveCanvas = write => queue(change, write);
  const { interaction, setInteraction, marquee, selectAll, clearSelection } = useInteractionHook(canvasSession, change);
  const layer = board?.layers.find(item => item.id === interaction.selection[0]);
  const { images, imagesRead } = useImages(session);
  const registryRead = useReadState({ api, stamp: 0, id: 'canvas.engine.list', args: '{}', schema: engines }), registry = registryRead.value;
  usePageContext({ api, route: '/canvas', ...boardContext({ documents, doc, board, boards, selected: interaction.selection }),
    scope: { documentId: change.documentId, artboardId: change.artboardId, layerId: layer?.id } });
  const reads = useEditorReads(canvasSession, change, !!board?.layers.some(item => item.content.kind === 'image'));
  const basics = canvasBasics({ session, target: change, interaction, save });
  function open(id: string, slug?: string) { selectDocument(id); if (slug) options.openCanvas?.(slug); }
  return {
    t, documents, doc, boards, board, layer, images, selectBoard, registry, interaction, api, status, ...reads, ...basics, selectAll, clearSelection,
    selectDocument: (id: string) => open(id, documents.find(item => item.id === id)?.slug),
    async create(data: FormData) {
      const result = await save(() => invoke('canvas.document.create', { id: crypto.randomUUID(), name: field(data, 'name'),
        pageId: crypto.randomUUID(), artboardId: crypto.randomUUID(), mode: field(data, 'mode') }));
      const parsed = document.safeParse(result);
      if (parsed.success) open(parsed.data.id, parsed.data.slug);
    },
    ...inspectorEdits({ invoke, save, change, layer, board, images, layerIds: interaction.selection }),
    ...canvasEdits({ session, interaction, setInteraction, save, marquee, t }),
    failures: [listedRead, registryRead, imagesRead, ...reads.failures],
  };
}

function inspectorEdits({ invoke, save, change, layer, board, images, layerIds }: {
  invoke: Session['invoke']; save: SaveCanvas; change: Target; layer?: Layer; board?: Artboard; images: z.infer<typeof asset>[]; layerIds: string[];
}) {
  return {
    addBoard: (data: FormData) => save(next => invoke('canvas.artboard.add', boardInput(data, next))),
    resizeCopy: (preset: CanvasResizePreset) => save(next => invoke('canvas.artboard.resize_copy', { ...next, preset })),
    addLayer: (data: FormData) => save(next => invoke('canvas.layer.add', { ...next, layer: newLayer(data, { board, images }) })),
    setFont: (data: FormData) => save(next => invoke('canvas.layer.set_font', { ...next, id: layer?.id, fontId: field(data, 'fontId') || null })),
    applyBrand: (data: FormData) => save(next => invoke('brand.apply_to_canvas', { ...next, layerIds, brandId: field(data, 'brandId'),
      colorName: field(data, 'colorName') || null, fontId: field(data, 'fontId') || null })),
    move: (data: FormData) => save(next => invoke('canvas.layer.transform', { ...next, id: layer?.id, ...newPosition(data, layer), anchor: field(data, 'anchor'), rotation: Number(field(data, 'rotation')) })),
    order: (data: FormData) => save(next => invoke('canvas.layer.order', { ...next, id: layer?.id, index: Number(field(data, 'order')) })),
    exportPng: () => invoke('canvas.export.png', { documentId: change.documentId, artboardId: change.artboardId, id: crypto.randomUUID() }),
    exportSvg: () => invoke('canvas.export.svg', { documentId: change.documentId, artboardId: change.artboardId, id: crypto.randomUUID() }),
  };
}

function merged(items: Doc[], latest: Doc) {
  return items.some(item => item.id === latest.id) ? items.map(item => item.id === latest.id && item.revision < latest.revision ? latest : item) : [...items, latest];
}

function selection(input: { documents: Doc[]; documentId?: string; boardId?: string; slug?: string }) {
  const doc = input.documents.find(doc => doc.slug === input.slug) ?? input.documents.find(doc => doc.id === input.documentId) ?? input.documents[0];
  const boards = doc?.pages.flatMap(page => page.artboards) ?? [];
  return { doc, boards, board: boards.find(item => item.id === input.boardId) ?? boards[0] };
}
function boardContext(input: ReturnType<typeof selection> & { documents: Doc[]; selected: string[] }) {
  const { documents, doc, board, boards } = input;
  return { selected: [doc?.id, board?.id, ...input.selected].filter(value => value !== undefined),
    visible: [...documents, ...boards, ...(board?.layers ?? [])].map(value => value.id) };
}
function boardInput(data: FormData, change: Target) {
  return { documentId: change.documentId, revision: change.revision, pageId: field(data, 'pageId') || crypto.randomUUID(),
    newPageName: field(data, 'pageName') || undefined,
    artboard: { id: crypto.randomUUID(), name: field(data, 'name'), width: Number(field(data, 'width')), height: Number(field(data, 'height')) } };
}

function newLayer(data: FormData, { board, images }: { board?: Artboard; images: readonly z.infer<typeof asset>[] }): Layer {
  const kind = field(data, 'kind') as keyof typeof content;
  const parentId = field(data, 'parentId') || null;
  const layer = content[kind](data);
  const box = newLayerBounds(board?.layers ?? [], kind, parentId);
  const image = layer.kind === 'image' ? images.find(item => item.id === layer.assetId) : undefined;
  return { id: crypto.randomUUID(), parentId, name: field(data, 'name'), rotation: 0, content: layer,
    bounds: board && image ? fitImageBounds(box, { image: image.probe, artboard: board }) : box };
}

function useImages({ api, stamp }: Pick<Session, 'api' | 'stamp'>) {
  const imagesRead = useReadState({ api, stamp, id: 'library.list', args: '{"kind":"image","limit":100}', schema: assets });
  return { imagesRead, images: imagesRead.value?.items.filter(asset => rasterMime.safeParse(asset.mime).success) ?? [] };
}
function coordinates(doc?: Doc, board?: { id: string }): Target {
  return { documentId: doc?.id, artboardId: board?.id, revision: doc?.revision };
}

/** The fields start at the current corner. Sending them unchanged would refuse a layer that hangs off the artboard. */
export function newPosition(data: FormData, layer?: Pick<Layer, 'bounds'>) {
  const x = Number(field(data, 'x')), y = Number(field(data, 'y'));
  const unmoved = field(data, 'anchor') === 'top-left' && x === layer?.bounds.x && y === layer.bounds.y;
  return unmoved ? {} : { x, y };
}
