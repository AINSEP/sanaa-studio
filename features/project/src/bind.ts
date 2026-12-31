import { projectVersions, type VersionStore } from './versions/index.js';
import type { ProjectDeps, ProjectService } from './ports.js';
import { createProjects } from './service.js';
import { projectTools } from './tools.js';

export function bindProject(deps: ProjectDeps, store?: VersionStore): { service: ProjectService; tools: ReturnType<typeof projectTools> } {
  const service = createProjects(deps);
  const tools = projectTools(service, store && projectVersions(deps.projects, store));
  return { service, tools };
}
