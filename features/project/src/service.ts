import { Refusal, requireFound, sanaaMetadata, type Project, type ProjectDocument, type ProjectMetadata } from '@sanaa/contracts';
import type { ClipLink as Locator, ProjectDeps, ProjectService } from './ports.js';
import { createCaptionService, readCaptions } from './caption-service.js';

export function createProjects(deps: ProjectDeps): ProjectService {
  const { projects, format, requireVideo } = deps;
  const get = async ({ id }: { id: string }) => requireFound(await projects.get(id), 'The project does not exist.');
  const change = async (input: Pick<Project, 'id' | 'revision'>, patch: (document: ProjectDocument) => ProjectDocument) => {
    const current = await get(input);
    if (current.revision !== input.revision) throw changed();
    const next = { ...current, document: patch(current.document), revision: input.revision + 1 };
    if (!await projects.replace(next, input.revision)) throw changed();
    return next;
  };
  return {
    get, list: projects.list, captions: createCaptionService(deps, { get, change }),
    async render({ id, revision, preset, burnCaptions }) {
      const project = await get({ id });
      if (project.revision !== revision) throw changed();
      return deps.render.start({ project, preset, burnCaptions });
    },
    async importProject({ id, text }: { id: string; text: string }) {
      const document = removeImportedLinks(format.read(text));
      readCaptions(document);
      format.write(document);
      const project = { id, revision: 0, document };
      if (!await projects.insert(project)) throw new Refusal('conflict', 'A project with this ID already exists.');
      return project;
    },
    async exportProject(input: { id: string }) {
      return { text: format.write((await get(input)).document) };
    },
    async link(input: Locator) {
      if (input.assetId) await requireVideo(input.assetId);
      return change(input, document => linkClip(document, input));
    },
  };
}

function changed() { return new Refusal('conflict', 'The project changed. Reload it and try again.'); }

function linkClip(document: ProjectDocument, input: Locator) {
  const clip = document.tracks[input.track]?.items[input.item];
  if (clip?.kind !== 'clip') throw new Refusal('not_found', 'The project clip does not exist.');
  const tracks = document.tracks.map((lane, row) => row !== input.track ? lane : ({
    ...lane, items: lane.items.map((item, column) => column !== input.item ? item :
      ({ ...clip, metadata: setLink(clip.metadata, input.assetId) })),
  }));
  return { ...document, tracks };
}

function removeImportedLinks(document: ProjectDocument) {
  return { ...document, tracks: document.tracks.map(track => ({
    ...track, items: track.items.map(item => item.kind === 'clip' ? { ...item, metadata: setLink(item.metadata, null) } : item),
  })) };
}

function setLink(metadata: ProjectMetadata, assetId: string | null) {
  const local = { ...sanaaMetadata(metadata) };
  if (assetId) return { ...metadata, sanaa: { ...local, assetId } };
  if (!Object.hasOwn(local, 'assetId')) return metadata;
  delete local.assetId;
  return { ...metadata, sanaa: local };
}
