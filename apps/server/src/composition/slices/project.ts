import { randomUUID } from 'node:crypto';
import type { TransactionalSql } from '@sanaa/contracts';
import { bindProject, type ProjectDeps } from '@sanaa/project';
import { createProjectRepo, createVersionStore } from '@sanaa/project/sql';
import { otio } from '@sanaa/project-formats';
import { captions } from '@sanaa/project-formats/captions';

export function mountProject(sql: TransactionalSql, { clock, ...deps }: { clock(): number } & Pick<ProjectDeps, 'media' | 'render' | 'captionGeneration'>): ReturnType<typeof bindProject> {
  return bindProject({ versions: { clock, versionId: randomUUID }, projects: createProjectRepo(sql), format: otio, captionFormat: captions, ...deps }, createVersionStore(sql));
}
