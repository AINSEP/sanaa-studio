import { studioLimits } from '@sanaa/contracts';
import { canvasResizeSizes, Refusal, requireFound, type Artboard, type Asset, type CanvasDocument, type Layer } from '@sanaa/contracts';
import type { CanvasDeps } from './ports.js';

import { createMutator, requireBoard, type BoardRef, type Change, type Edit } from './edit.js';
import { applyStyle, changeFont } from './typography.js';
import { historyActions } from './history.js';
import { directEdits, engineEdits, interactionEdits, vectorEdits } from './direct.js';

import { boardCommands } from './board-commands.js';
import { clipboardActions } from './clipboard.js';
import { resizeActions, setResizeRules } from './resize.js';
import type { CreateDocumentInput } from './tool-inputs.js';

function firstArtboardSize({ preset, width, height }: CreateDocumentInput) {
  if (width === undefined && height === undefined) return preset ? canvasResizeSizes[preset] : { width: 1280, height: 720 };
  if (preset) throw new Refusal('invalid_input', 'Choose either an artboard preset or custom width and height.');
  if (width === undefined || height === undefined) throw new Refusal('invalid_input', 'A custom artboard size needs both width and height.');
  return { width, height };
}

function createDocument(input: CreateDocumentInput, engine: string): CanvasDocument {
  const base = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'canvas';
  return { id: input.id, name: input.name, slug: base + '-' + input.id, revision: 0, mode: input.mode ?? 'design', engine,
    pages: [{ id: input.pageId, name: 'Page 1', artboards: [{ id: input.artboardId, name: 'Artboard 1', ...firstArtboardSize(input), layers: [] }] }],
  } satisfies CanvasDocument;
}

function createBoards(mutate: ReturnType<typeof createMutator>) {
  return async (input: { documentId: string; revision: number; pageId: string; newPageName?: string; artboard: Omit<Artboard, 'layers'> }) => mutate(input, doc => {
    const existing = doc.pages.find(page => page.id === input.pageId);
    const page = existing ?? { id: input.pageId, name: input.newPageName ?? 'Page', artboards: [] };
    if (!existing) {
      if (doc.pages.length >= studioLimits.canvasPages) throw new Refusal('conflict', 'This document has reached its page limit.');
      doc.pages.push(page);
    }
    if (page.artboards.length >= studioLimits.canvasArtboards) throw new Refusal('conflict', 'This page has reached its artboard limit.');
    if (doc.pages.some(page => page.artboards.some(board => board.id === input.artboard.id))) throw new Refusal('conflict', 'That artboard already exists.');
    page.artboards.push({ ...input.artboard, layers: [] });
  }, 'artboard.add');
}

function deleteBoard(mutate: ReturnType<typeof createMutator>, input: Change) {
  return mutate(input, doc => {
    const page = requireFound(doc.pages.find(page => page.artboards.some(board => board.id === input.artboardId)), 'Artboard not found.');
    const artboardCount = doc.pages.reduce((total, page) => total + page.artboards.length, 0);
    if (artboardCount <= 1) throw new Refusal('conflict', 'Cannot delete the last artboard in a canvas document.');
    page.artboards = page.artboards.filter(board => board.id !== input.artboardId);
  }, 'artboard.delete');
}

export function createCanvas(deps: CanvasDeps) {
  const get = async (id: string): Promise<CanvasDocument> => requireFound(await deps.documents.get(id), 'Canvas document not found.');
  const board = async (input: BoardRef) => requireBoard(await get(input.documentId), input.artboardId);
  const layers = async (input: BoardRef): Promise<Layer[]> => (await board(input)).layers;
  const mutate = createMutator(deps, get);
  const edit: Edit = (input, apply, command) => mutate(input, doc => apply(requireBoard(doc, input.artboardId)), command);
  const interactions = interactionEdits(get);
  return {
    get, layers, applyStyle: applyStyle({ edit, selection: interactions.getInteraction, requireFont: deps.requireFont }),
    setFont: changeFont({ edit, requireFont: deps.requireFont }), ...boardCommands(deps, edit), ...clipboardActions({ board, edit, nextId: deps.nextId }), addBoard: createBoards(mutate),
    deleteBoard: (input: Change) => deleteBoard(mutate, input),
    ...resizeActions({ mutate, nextId: deps.nextId }), setResizeRules: setResizeRules(edit),
    ...directEdits(edit), ...vectorEdits(deps, edit), ...interactions, ...engineEdits(deps, mutate),
    list: (input: { after?: string; limit: number }): Promise<CanvasDocument[]> => deps.documents.list(input),
    async find(input: BoardRef & { query: string }): Promise<Layer[]> {
      const query = input.query.toLocaleLowerCase();
      return (await layers(input)).filter(layer => layer.name.toLocaleLowerCase().includes(query)
        || (layer.content.kind === 'text' && layer.content.text.toLocaleLowerCase().includes(query)));
    },
    async create(input: CreateDocumentInput): Promise<CanvasDocument> {
      const doc = createDocument(input, deps.engines.defaults[input.mode ?? 'design']);
      return await deps.documents.insert(doc) ? doc : get(doc.id);
    },
    ...historyActions(deps.documents, get),
    mediaLinks: async (input: BoardRef) => mediaLinks(deps, await board(input)),
    boardMediaLinks: (artboard: Artboard) => mediaLinks(deps, artboard),
    async preview(input: BoardRef & { maxSize: number }) {
      const data = await deps.renderer.previewPng({ artboard: await board(input), maxSize: input.maxSize });
      return { content: [{ type: 'image', mimeType: 'image/png', data }] };
    },
    async exportPng(input: BoardRef & { id: string }): Promise<Asset> {
      const doc = await get(input.documentId);
      return deps.renderer.exportPng({ id: input.id, name: doc.name.slice(0, 150) + '.png', artboard: requireBoard(doc, input.artboardId), documentId: doc.id, revision: doc.revision });
    },
    async exportSvg(input: BoardRef & { id: string }): Promise<Asset> {
      const doc = await get(input.documentId);
      return deps.renderer.exportSvg({ id: input.id, name: doc.name.slice(0, 150) + '.svg', artboard: requireBoard(doc, input.artboardId), documentId: doc.id, revision: doc.revision });
    },
  };
}

async function mediaLinks(deps: CanvasDeps, board: Artboard) {
  const images = board.layers.flatMap(layer => layer.content.kind === 'image'
    ? [{ layerId: layer.id, assetId: layer.content.assetId }] : []);
  const available = new Map([...new Set(images.map(link => link.assetId))].map(id => [id, deps.imageAvailable(id)]));
  return Promise.all(images.map(async link => ({ ...link, state: await available.get(link.assetId) ? 'available' as const : 'missing' as const })));
}
