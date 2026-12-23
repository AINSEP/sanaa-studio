import type { SqlPort } from '@sanaa/contracts';
import { bindProject, type ProjectDeps } from '@sanaa/project';
import { createProjectRepo } from '@sanaa/project/sql';
import { otio } from '@sanaa/project-formats';
import { captions } from '@sanaa/project-formats/captions';

export function mountProject(sql: SqlPort, deps: Pick<ProjectDeps, 'media' | 'render' | 'captionGeneration'>): ReturnType<typeof bindProject> {
  return bindProject({ projects: createProjectRepo(sql), format: otio, captionFormat: captions, ...deps });
}
