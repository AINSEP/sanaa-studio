import { Refusal, requireFound, type Project, type ProjectDocument, type VersionSummary, type VersionTarget } from '@sanaa/contracts';
import { emptyHistory, projectChanged } from '../history.js';
import type { ProjectRepo, Revision, VersionRuntime } from '../ports.js';

export interface VersionStore {
  transaction<T>(work: () => Promise<T>): Promise<T>;
  list(id: string): Promise<VersionSummary[]>;
  get(target: VersionTarget): Promise<VersionSummary & { document: ProjectDocument }>;
  insert(summary: VersionSummary, document: string): Promise<void>;
  remove(target: VersionTarget): Promise<VersionTarget>;
}

async function capture({ store, runtime }: { store: VersionStore; runtime: VersionRuntime }, { id, revision, document }: Project, name: string) {
  const text = JSON.stringify(document);
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > 32 * 1024 ** 2) throw new Refusal('invalid_input', 'This project exceeds the 32 MiB restore point limit.');
  const saved = await store.list(id);
  if (saved.length >= 50 || saved.reduce((total, item) => total + item.bytes, bytes) > 128 * 1024 ** 2) {
    throw new Refusal('conflict', 'Delete a restore point to make room before saving or restoring.');
  }
  const summary = { id, versionId: runtime.versionId(), revision, name, bytes, tracks: document.tracks.length, createdAt: runtime.clock() };
  await store.insert(summary, text);
  return summary;
}

export function projectVersions(projects: ProjectRepo, store: VersionStore, runtime: VersionRuntime) {
  async function current({ id, revision }: Revision) {
    const live = requireFound(await projects.get(id), 'The project does not exist.');
    if (live.revision !== revision) throw projectChanged();
    return live;
  }
  return {
    list: ({ id }: { id: string }) => store.list(id),
    get: store.get,
    remove: store.remove,
    save: (input: Revision & { name: string }) => store.transaction(async () => capture({ store, runtime }, await current(input), input.name)),
    restore: (input: Revision & VersionTarget) => store.transaction(async () => {
      const live = await current(input);
      const { document } = await store.get(input);
      const backup = await capture({ store, runtime }, live, 'Before restore at revision ' + live.revision);
      const next = { id: live.id, revision: live.revision + 1, document };
      if (!await projects.commit({ next, expected: live.revision, history: emptyHistory() })) throw projectChanged();
      return { project: next, backup };
    }),
  };
}
