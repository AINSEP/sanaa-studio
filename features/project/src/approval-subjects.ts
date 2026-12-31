import { lookUp, unread, type ApprovalSubject } from '@sanaa/contracts';
import type { ProjectService } from './ports.js';

type Projects = Pick<ProjectService, 'get'>;
type Change = { id: string; revision: number };

/** Track and item numbers only mean something at the revision the request read. */
async function atRevision(projects: Projects, { id, revision }: Change) {
  const found = await lookUp(() => projects.get({ id }));
  return found?.revision === revision ? found : undefined;
}

export async function deleteProject(projects: Projects, { id }: Change, count = 0): Promise<ApprovalSubject> {
  const found = await lookUp(() => projects.get({ id }));
  if (!found) return unread('Delete a video project that could not be looked up (ID {id})?', id);
  if (count) return { sentence: 'Delete the video project {project} and all its restore points ({count})?',
    values: { project: found.document.name, count }, covers: ['id', 'revision'] };
  return { sentence: 'Delete the video project {project}?', values: { project: found.document.name }, covers: ['id', 'revision'] };
}

export async function deleteClip(projects: Projects, input: Change & { track: number; item: number; mode: 'ripple' | 'gap' }): Promise<ApprovalSubject> {
  const found = await atRevision(projects, input);
  const clip = found?.document.tracks[input.track]?.items[input.item];
  if (!found || clip?.kind !== 'clip') return unread('Delete a clip that could not be looked up (video project ID {id})?', input.id);
  return {
    sentence: input.mode === 'ripple' ? 'Delete the clip {clip} from track {track} of the video project {project}, and close the gap?'
      : 'Delete the clip {clip} from track {track} of the video project {project}, and leave a gap?',
    values: { clip: clip.name || clip.reference.name, track: input.track + 1, project: found.document.name },
    covers: ['id', 'revision', 'track', 'item', 'mode'],
  };
}

export async function removeTrack(projects: Projects, input: Change & { track: number }): Promise<ApprovalSubject> {
  const found = await atRevision(projects, input);
  const track = found?.document.tracks[input.track];
  if (!found || !track) return unread('Remove a track that could not be looked up (video project ID {id})?', input.id);
  return {
    sentence: 'Remove track {number}, named {track}, from the video project {project}, with everything on it (clips: {clips})?',
    values: { number: input.track + 1, track: track.name, clips: track.items.filter(item => item.kind === 'clip').length, project: found.document.name },
    covers: ['id', 'revision', 'track'],
  };
}
