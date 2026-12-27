import { appendHistory } from '@sanaa/command-history';
import { projectDocument, projectNode, projectTimelineEdits, projectTrack, Refusal, studioLimits, type Project, type ProjectDocument } from '@sanaa/contracts';
import { z } from 'zod';
import type { ProjectRepo, Revision } from './ports.js';

const limit = 100;
// A journal written with the earlier limit still opens before its next edit trims it.
const storedLimit = 500;
/** How much history one project keeps. A timeline of 20,000 items is about 5 MB, twice that for one step. */
const budget = 32_000_000;
const command = z.enum([...projectTimelineEdits, 'project.clip.link', 'project.caption.import', 'project.caption.update']);
type ProjectCommand = z.infer<typeof command>;
const metadata = z.custom<ProjectDocument['metadata']>(value => typeof value === 'object' && value !== null && !Array.isArray(value));
const markers = z.custom<ProjectDocument['stack']['markers']>(value => Array.isArray(value) && value.length <= studioLimits.projectMarkers);
const items = z.custom<ProjectDocument['tracks'][number]['items']>(value => Array.isArray(value) && value.length <= studioLimits.projectItems);
// Only a restore needs to traverse old clips, markers and metadata.
const storedTrack = projectTrack.extend({ metadata, markers, items });
const storedDocument = projectDocument.extend({
  metadata, stack: projectNode.extend({ metadata, markers }), tracks: z.array(storedTrack).max(studioLimits.projectTracks),
});
const entry = z.strictObject({ command, revision: z.number().int().nonnegative(), before: storedDocument, after: storedDocument });
export const projectHistory = z.strictObject({ past: z.array(entry).max(storedLimit), future: z.array(entry).max(storedLimit) });
export type ProjectHistory = z.infer<typeof projectHistory>;
export type HistoryDirection = 'undo' | 'redo';

export const emptyHistory = (): ProjectHistory => ({ past: [], future: [] });

export function remember(history: ProjectHistory, latest: z.infer<typeof entry>): ProjectHistory {
  const encoder = new TextEncoder();
  const emptySize = JSON.stringify(emptyHistory()).length;
  const bytes = encoder.encode(JSON.stringify(latest)).length;
  // Undo cannot skip an edit, so an edit that will not fit also ends the older undo chain.
  if (emptySize + bytes > budget) return emptyHistory();
  return appendHistory(history, latest, {
    entryLimit: limit, byteLimit: budget,
    measureEntry: value => value === latest ? bytes : encoder.encode(JSON.stringify(value)).length,
    stackOverhead: count => emptySize + count - 1,
  });
}

function stepHistory(history: ProjectHistory, direction: HistoryDirection) {
  const undoing = direction === 'undo';
  const from = undoing ? history.past : history.future;
  const edit = from.at(-1);
  if (!edit) throw new Refusal('not_found', 'This project has no edit to ' + direction + '.');
  const checked = projectDocument.safeParse(undoing ? edit.before : edit.after);
  if (!checked.success) throw damagedHistory();
  return {
    document: checked.data,
    history: undoing ? { past: from.slice(0, -1), future: [...history.future, edit] } :
      { past: [...history.past, edit], future: from.slice(0, -1) },
  };
}

type HistoryChange = { document: ProjectDocument; history: ProjectHistory };
export type ChangeProject = (input: Revision, update: (current: HistoryChange & { revision: number }) =>
  HistoryChange | Promise<HistoryChange>) => Promise<Project>;

export function damagedHistory() {
  return new Refusal('invalid_input', 'The saved project history is damaged.');
}

export function projectChanged() {
  return new Refusal('conflict', 'The project changed. Reload it and try again.');
}

export type RecordProject = (input: Revision, command: ProjectCommand,
  patch: (document: ProjectDocument) => ProjectDocument | Promise<ProjectDocument>) => Promise<Project>;

export function historyActions(repo: ProjectRepo, change: ChangeProject) {
  return {
    async list({ id }: { id: string }) {
      const { past, future } = await repo.history(id);
      const summary = ({ command, revision }: z.infer<typeof entry>) => ({ command, revision });
      return { undo: past.slice().reverse().map(summary), redo: future.slice().reverse().map(summary), limit };
    },
    step(input: Revision & { direction: HistoryDirection }) {
      return change(input, ({ history }) => stepHistory(history, input.direction));
    },
  };
}
