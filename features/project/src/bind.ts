import { toolRisks, type Risk } from '@sanaa/contracts';
import type { ProjectDeps, ProjectService } from './ports.js';
import { createProjects } from './service.js';
import { projectTools } from './tools.js';

export function bindProject(deps: ProjectDeps): { service: ProjectService; tools: ReturnType<typeof projectTools>; derived: Record<string, Risk> } {
  const service = createProjects(deps);
  const tools = projectTools(service);
  return { service, tools, derived: toolRisks(tools) };
}
