import { useState } from 'react';
import { projectVersion, versionList, versionRestore, versionSummary, versionTarget, type Project } from '@sanaa/contracts';
import { useReadState, type Session } from '../../shared/hooks.js';

export function useProjectVersions({ api, stamp, invoke }: Session, active?: Pick<Project, 'id' | 'revision'>) {
  const [selection, inspect] = useState<string>();
  const id = active?.id;
  const list = useReadState({ api, stamp, id: 'project.version.list', args: JSON.stringify({ id }), schema: versionList, enabled: !!id });
  // A project switch or an approved deletion can leave a cached document behind.
  const versionId = list.value?.find(point => point.id === id && point.versionId === selection)?.versionId;
  const detail = useReadState({ api, stamp, id: 'project.version.get', args: JSON.stringify({ id, versionId }),
    schema: projectVersion, enabled: !!versionId });
  return {
    list, detail, inspect,
    async save(name: string) {
      if (!active) return;
      return versionSummary.safeParse(await invoke('project.version.save', { id, revision: active.revision, name })).data;
    },
    async restore(versionId: string) {
      if (!active) return;
      return versionRestore.safeParse(await invoke('project.version.restore', { id, revision: active.revision, versionId })).data;
    },
    async remove(versionId: string) {
      if (!id) return;
      return versionTarget.safeParse(await invoke('project.version.delete', { id, versionId })).data;
    },
  };
}
