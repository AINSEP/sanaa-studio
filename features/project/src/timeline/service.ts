import { requireFound, type Project, type ProjectDocument } from '@sanaa/contracts';
import type { ProjectDeps, Revision } from '../ports.js';
import type { RecordProject } from '../history.js';
import { projectMediaKind } from '../media.js';
import * as edit from './edit.js';

type Input<E extends (input: never) => unknown> = Revision & Omit<Parameters<E>[0], 'document' | 'media'>;
type Action<E extends (input: never) => unknown> = (input: Input<E>) => Promise<Project>;
export type TimelineActions = { [K in 'addClip' | 'moveClip' | 'trimClip' | 'splitClip' | 'deleteClip' | 'addTrack' | 'removeTrack']: Action<(typeof edit)[K]> };

export function timelineActions(deps: Pick<ProjectDeps, 'format' | 'media'>, record: RecordProject): TimelineActions {
  const apply = <I extends Revision>(input: I, command: Parameters<RecordProject>[1],
    patch: (value: I & { document: ProjectDocument }) => ProjectDocument | Promise<ProjectDocument>) =>
    record(input, command, async document => {
      const next = await patch({ ...input, document });
      deps.format.write(next);
      return next;
    });
  return {
    addClip: (input: Input<typeof edit.addClip>) => apply(input, 'project.clip.add', async value => {
      const lane = requireFound(value.document.tracks[value.track], 'The project track does not exist.');
      const asset = await deps.media.requireAsset(value.assetId, projectMediaKind(lane.kind));
      const media = asset && { name: asset.name.slice(0, 160), availableRange: asset.durationMs === undefined ? null : {
        start: { value: 0, rate: 1000 }, duration: { value: asset.durationMs, rate: 1000 },
      } };
      return edit.addClip({ ...value, media: media || undefined });
    }),
    moveClip: (input: Input<typeof edit.moveClip>) => apply(input, 'project.clip.move', edit.moveClip),
    trimClip: (input: Input<typeof edit.trimClip>) => apply(input, 'project.clip.trim', edit.trimClip),
    splitClip: (input: Input<typeof edit.splitClip>) => apply(input, 'project.clip.split', edit.splitClip),
    deleteClip: (input: Input<typeof edit.deleteClip>) => apply(input, 'project.clip.delete', edit.deleteClip),
    addTrack: (input: Input<typeof edit.addTrack>) => apply(input, 'project.track.add', edit.addTrack),
    removeTrack: (input: Input<typeof edit.removeTrack>) => apply(input, 'project.track.remove', edit.removeTrack),
  };
}
