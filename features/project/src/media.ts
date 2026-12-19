import { linkedAsset, type Project, type ProjectMediaLink, type ProjectTrack } from '@sanaa/contracts';
import type { ProjectMedia, ProjectMediaKind } from './ports.js';

export function projectMediaKind(kind: ProjectTrack['kind']): ProjectMediaKind {
  return kind === 'Video' ? 'video' : 'audio';
}

export function projectMediaLinks(project: Project, media: ProjectMedia): Promise<ProjectMediaLink[]> {
  const available = new Map<string, Promise<boolean>>();
  const links = project.document.tracks.flatMap((lane, track) => lane.items.flatMap((clip, item) =>
    clip.kind === 'clip' ? [{ track, item, name: clip.name, assetId: linkedAsset(clip.metadata) ?? null,
      mediaKind: projectMediaKind(lane.kind) }] : []));
  return Promise.all(links.map(async link => {
    const { assetId, mediaKind } = link;
    if (!assetId) return { ...link, state: 'missing' as const };
    const key = mediaKind + '/' + assetId;
    const checked = available.get(key) ?? media.available(assetId, mediaKind);
    available.set(key, checked);
    return { ...link, state: await checked ? 'available' as const : 'missing' as const };
  }));
}
