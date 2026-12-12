import { captionTrack, orderedCues, projectCaptionData, Refusal, sanaaMetadata,
  type CaptionCue, type CaptionKind, type Project, type ProjectDocument } from '@sanaa/contracts';
import type { RecordProject } from './history.js';
import type { CaptionService, ProjectDeps, Revision as Locator } from './ports.js';

type Access = {
  get(input: { id: string }): Promise<Project>;
  record: RecordProject;
};

export function readCaptions(document: ProjectDocument): CaptionCue[] {
  const value = projectCaptionData(document.metadata);
  if (value === undefined) return [];
  const parsed = captionTrack.safeParse(value);
  if (!parsed.success) throw new Refusal('invalid_input', 'This project has an unsupported caption track.');
  return orderedCues(parsed.data.cues);
}

export function createCaptionService(deps: Pick<ProjectDeps, 'captionFormat' | 'format'>, access: Access): CaptionService {
  const save = (input: Locator, cues: CaptionCue[], command: 'project.caption.import' | 'project.caption.update') => access.record(input, command, document => {
    const local = { ...sanaaMetadata(document.metadata), captions: { version: 1, cues: orderedCues(cues) } };
    const next = { ...document, metadata: { ...document.metadata, sanaa: local } };
    // Keep both forms exportable after every edit.
    deps.captionFormat.write('srt', cues);
    deps.captionFormat.write('vtt', cues);
    deps.format.write(next);
    return next;
  });
  return {
    update: (input: Locator & { cues: CaptionCue[] }) => save(input, input.cues, 'project.caption.update'),
    importFile: (input: Locator & { kind: CaptionKind; text: string; replace: true }) =>
      save(input, deps.captionFormat.read(input.kind, input.text), 'project.caption.import'),
    async exportFile(input: { id: string; kind: CaptionKind }) {
      return { text: deps.captionFormat.write(input.kind, readCaptions((await access.get(input)).document)) };
    },
  };
}
