import type { Risk } from '@sanaa/contracts';
import type { ProjectDeps, ProjectService } from './ports.js';
import { createProjects } from './service.js';
import { projectTools } from './tools.js';

const derived = { 'project.list': 'read', 'project.get': 'read', 'project.media.links': 'read', 'project.create': 'write', 'project.import': 'write', 'project.export': 'read',
  'project.caption.import': 'write', 'project.caption.update': 'write', 'project.caption.export': 'read',
  'project.render': 'write', 'project.clip.link': 'write',
  'project.clip.add': 'write', 'project.clip.move': 'write', 'project.clip.trim': 'write', 'project.clip.split': 'write',
  'project.clip.delete': 'write', 'project.track.add': 'write', 'project.track.remove': 'write',
  'project.history.list': 'read', 'project.history.step': 'write' } satisfies Record<string, Risk>;

export function bindProject(deps: ProjectDeps): { service: ProjectService; tools: ReturnType<typeof projectTools>; derived: typeof derived } {
  const service = createProjects(deps);
  return { service, tools: projectTools(service), derived };
}
