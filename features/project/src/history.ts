import { projectDocument, projectTimelineEdits, Refusal, type Project, type ProjectDocument } from '@sanaa/contracts';
import { z } from 'zod';
import type { ProjectRepo, Revision } from './ports.js';

const limit = 50;
const budget = 4_000_000;
const command = z.enum([...projectTimelineEdits, 'project.clip.link', 'project.caption.import', 'project.caption.update']);
export type ProjectCommand = z.infer<typeof command>;
const entry = z.strictObject({ command, revision: z.number().int().nonnegative(), before: projectDocument, after: projectDocument });
export const projectHistory = z.strictObject({ past: z.array(entry).max(limit), future: z.array(entry).max(limit) });
export type ProjectHistory = z.infer<typeof projectHistory>;
export type HistoryDirection = 'undo' | 'redo';

export const emptyHistory = (): ProjectHistory => ({ past: [], future: [] });

export function remember(history: ProjectHistory, latest: z.infer<typeof entry>): ProjectHistory {
  const past = [latest];
  const encoder = new TextEncoder();
  let bytes = encoder.encode(JSON.stringify({ past, future: [] })).length;
  for (const previous of history.past.slice(1 - limit).reverse()) {
    bytes += 1 + encoder.encode(JSON.stringify(previous)).length;
    if (bytes > budget) break;
    past.push(previous);
  }
  return { past: past.reverse(), future: [] };
}

export function stepHistory(history: ProjectHistory, direction: HistoryDirection) {
  const undoing = direction === 'undo';
  const from = undoing ? history.past : history.future;
  const edit = from.at(-1);
  if (!edit) throw new Refusal('not_found', 'This project has no edit to ' + direction + '.');
  return {
    document: undoing ? edit.before : edit.after,
    history: undoing ? { past: from.slice(0, -1), future: [...history.future, edit] } :
      { past: [...history.past, edit], future: from.slice(0, -1) },
  };
}

type HistoryChange = { document: ProjectDocument; history: ProjectHistory };
export type ChangeProject = (input: Revision, update: (current: HistoryChange & { revision: number }) =>
  HistoryChange | Promise<HistoryChange>) => Promise<Project>;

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
