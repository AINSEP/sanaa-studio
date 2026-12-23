import { projectFrameRate, Refusal, requireFound, sanaaMetadata, type ProjectDocument, type ProjectMetadata } from '@sanaa/contracts';
import type { ClipLink as Locator, ProjectDeps, ProjectService } from './ports.js';
import { createCaptionService, readCaptions } from './caption-service.js';
import { historyActions, projectChanged, remember, type ChangeProject, type RecordProject } from './history.js';
import { projectMediaKind, projectMediaLinks } from './media.js';
import { timelineActions } from './timeline/service.js';

export function createProjects(deps: ProjectDeps): ProjectService {
  const { projects, format, media } = deps;
  const get = async ({ id }: { id: string }) => requireFound(await projects.get(id), 'The project does not exist.');
  const change: ChangeProject = async (input, update) => {
    const current = await get(input);
    if (current.revision !== input.revision) throw projectChanged();
    const history = await projects.history(current.id, current.revision);
    const revision = current.revision + 1;
    const updated = await update({ document: current.document, history, revision });
    const next = { ...current, document: updated.document, revision };
    if (!await projects.commit({ next, expected: input.revision, history: updated.history })) throw projectChanged();
    return next;
  };
  const record: RecordProject = (input, command, patch) => change(input, async ({ document: before, history, revision }) => {
    const after = await patch(before);
    return { document: after, history: remember(history, { command, revision, before, after }) };
  });
  return {
    get, list: projects.list, captions: createCaptionService(deps, { get, record }),
    timeline: timelineActions(deps, record), history: historyActions(projects, change),
    async render({ id, revision, preset, burnCaptions, jobId, name }) {
      const project = await get({ id });
      if (project.revision !== revision) throw projectChanged();
      return deps.render.start({ project, preset, burnCaptions, jobId, name });
    },
    create: input => createEmpty(deps.projects, input),
    async remove({ id, revision }) {
      await get({ id });
      if (!await projects.remove(id, revision)) throw projectChanged();
      return { id };
    },
    importProject: input => insertImported(deps, input),
    async exportProject(input: { id: string }) {
      return { text: format.write((await get(input)).document) };
    },
    mediaLinks: project => projectMediaLinks(project, media),
    async link(input: Locator) {
      return record(input, 'project.clip.link', async document => {
        const { track } = requireClip(document, input);
        if (input.assetId) await media.requireAsset(input.assetId, projectMediaKind(track.kind));
        return linkClip(document, input);
      });
    },
  };
}

async function createEmpty(projects: ProjectDeps['projects'], { id, name, frameRate }: Parameters<ProjectService['create']>[0]) {
  const created = { id, revision: 0, document: emptyDocument(name, frameRate) };
  if (await projects.insert(created)) return created;
  const existing = requireFound(await projects.get(id), 'The project does not exist.');
  const sameRate = frameRate === undefined || projectFrameRate(existing.document) === frameRate;
  if (existing.document.name === name && sameRate) return existing;
  throw new Refusal('conflict', 'A different project with this ID already exists.');
}

async function insertImported({ projects, format }: ProjectDeps, { id, text }: { id: string; text: string }) {
  const document = removeImportedLinks(format.read(text));
  readCaptions(document);
  format.write(document);
  const project = { id, revision: 0, document };
  if (!await projects.insert(project)) throw new Refusal('conflict', 'A project with this ID already exists.');
  return project;
}

// The model holds the frame rate as the rate of the timeline start; without one it is 30.
function emptyDocument(name: string, frameRate?: number): ProjectDocument {
  const node = { name: '', metadata: {}, markers: [] };
  return { name, metadata: {}, globalStart: frameRate === undefined ? null : { value: 0, rate: frameRate }, stack: node,
    tracks: (['Video', 'Audio'] as const).map(kind => ({ ...node, kind, items: [] })) };
}

function requireClip(document: ProjectDocument, input: Locator) {
  const track = document.tracks[input.track];
  const clip = track?.items[input.item];
  if (!track || clip?.kind !== 'clip') throw new Refusal('not_found', 'The project clip does not exist.');
  return { track, clip };
}

function linkClip(document: ProjectDocument, input: Locator) {
  const { clip } = requireClip(document, input);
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
