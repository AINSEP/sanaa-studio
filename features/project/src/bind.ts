import { projectVersions, type VersionStore } from './versions/index.js';
import type { ProjectDeps, ProjectService } from './ports.js';
import { createProjects } from './service.js';
import { projectTools } from './tools.js';

export function bindProject(deps: ProjectDeps, store?: VersionStore): { service: ProjectService; tools: ReturnType<typeof projectTools> } {
  const service = createProjects(deps);
  const runtime = deps.versions ?? { clock: Date.now, versionId: () => crypto.randomUUID() };
  const tools = projectTools(service, store && projectVersions(deps.projects, store, runtime));
  return { service, tools };
}
