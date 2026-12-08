import type { SqlPort } from '@sanaa/contracts';
import { bindProject, createProjectRepo, type ProjectDeps } from '@sanaa/project';
import { otio } from '@sanaa/project-formats';
import { captions } from '@sanaa/project-formats/captions';

export function mountProject(sql: SqlPort, requireVideo: ProjectDeps['requireVideo']): ReturnType<typeof bindProject> {
  return bindProject({ projects: createProjectRepo(sql), format: otio, captionFormat: captions, requireVideo });
}
