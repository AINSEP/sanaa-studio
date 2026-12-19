import { bindMediaReferences, type MediaReferences } from '@sanaa/media-library';
import type { ProjectService } from '@sanaa/project';
import type { mountCanvas } from '../slices/canvas.js';

type Canvas = ReturnType<typeof mountCanvas>['service'];
export function mediaReferences({ canvas, project }: { canvas: Canvas; project: ProjectService }) {
  return bindMediaReferences({
    canvas: {
      list: input => canvasReferences(canvas, input),
      relink: ({ collection: _collection, ...input }) => canvas.relink(input),
    },
    project: {
      list: input => projectReferences(project, input),
      relink: ({ collection: _collection, ...input }) => project.link(input),
    },
  });
}

async function canvasReferences(canvas: Canvas, input: Parameters<MediaReferences['canvas']['list']>[0]) {
  const documents = await canvas.list(input);
  return Promise.all(documents.map(async document => {
    const { id, revision, pages } = document;
    const boards = pages.flatMap(page => page.artboards);
    const missing = await Promise.all(boards.map(async board => {
      const links = await canvas.boardMediaLinks(board);
      return links.filter(link => link.state === 'missing').map(({ layerId, assetId }) => ({
        collection: 'canvas' as const, documentId: id, revision, artboardId: board.id, id: layerId, assetId, mediaKind: 'image' as const,
      }));
    }));
    return { id, missing: missing.flat() };
  }));
}

async function projectReferences(project: ProjectService, input: Parameters<MediaReferences['project']['list']>[0]) {
  const documents = await project.list(input);
  return Promise.all(documents.map(async ({ id }) => {
    const saved = await project.get({ id });
    const links = await project.mediaLinks(saved);
    return { id, missing: links.filter(link => link.state === 'missing').map(({ state: _state, ...link }) => ({
      ...link, collection: 'project' as const, id, revision: saved.revision,
    })) };
  }));
}
