import type { ProjectDeps, ProjectService } from './ports.js';
import { createProjects } from './service.js';
import { projectTools } from './tools.js';

export function bindProject(deps: ProjectDeps): { service: ProjectService; tools: ReturnType<typeof projectTools> } {
  const service = createProjects(deps);
  const tools = projectTools(service);
  return { service, tools };
}
